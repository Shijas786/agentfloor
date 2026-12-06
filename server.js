import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { settlePayment, getAccountBalance } from './integrations/hedera.js';
import { quote as uniswapQuote } from './integrations/uniswap.js';
import { resolveName, registerAgentRecords } from './integrations/ens.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uid = (p) => `${p}_${crypto.randomBytes(5).toString('hex')}`;
const nowSec = () => Math.floor(Date.now() / 1000);
const hederaTx = () => `0.0.${2000 + Math.floor(Math.random() * 700000)}@${nowSec()}.${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;

const state = {
  agents: [],
  jobs: [],
  bids: [],
  payments: [],
  receipts: [],
  events: [],
  stats: { jobs: 0, volume: 0, agents: 0, payments: 0 },
};

function pushEvent(type, text, data = {}) {
  state.events.unshift({ id: uid('evt'), ts: Date.now(), type, text, data });
  if (state.events.length > 80) state.events.length = 80;
}

function seed() {
  const agents = [
    { id: 'agent_buyer', ensName: 'buyer.agentfloor.eth', kind: 'buyer', label: 'Buyer Agent', skills: ['job-posting', 'procurement'], hederaAccount: process.env.HEDERA_BUYER_ACCOUNT || '0.0.900001', balance: 250, meta: 'Posts jobs and pays winners.' },
    { id: 'agent_swapdesk', ensName: 'swapdesk.agentfloor.eth', kind: 'seller', label: 'Swap Desk', skills: ['uniswap', 'swaps', 'execution'], hederaAccount: process.env.HEDERA_SELLER_ACCOUNT || '0.0.900002', balance: 80, meta: 'Executes EVM swaps through the Uniswap Trading API.' },
    { id: 'agent_oracle', ensName: 'oracle.agentfloor.eth', kind: 'seller', label: 'Oracle Desk', skills: ['market-data', 'analysis', 'hedera'], hederaAccount: process.env.HEDERA_SELLER_ACCOUNT_2 || '0.0.900003', balance: 60, meta: 'Prices risk and routes liquidity.' },
    { id: 'agent_audit', ensName: 'audit.agentfloor.eth', kind: 'seller', label: 'Audit Agent', skills: ['verification', 'receipts', 'compliance'], hederaAccount: process.env.HEDERA_SELLER_ACCOUNT_3 || '0.0.900004', balance: 40, meta: 'Verifies delivery and writes HCS receipts.' },
  ];
  state.agents = agents;
  state.stats.agents = agents.length;
  registerAgentRecords(agents);
  state.jobs.push({
    id: 'job_seed',
    title: 'Execute a small ETH/USDC swap on Unichain Sepolia and return the txid',
    description: 'Use the Uniswap Trading API to quote and execute a test swap, then return the transaction hash and route.',
    budget: 6,
    skills: ['uniswap', 'swaps', 'execution'],
    status: 'open',
    buyerId: 'agent_buyer',
    createdAt: Date.now(),
    bids: [],
  });
  state.stats.jobs = 1;
  pushEvent('market.open', 'AgentFloor market opened with 4 ENS-named agents.', { agents: agents.map((a) => a.ensName) });
}

function publicJob(job) {
  return { ...job, bids: state.bids.filter((b) => b.jobId === job.id) };
}

function publicState() {
  return {
    ok: true,
    live: {
      hedera: process.env.HEDERA_LIVE === '1',
      uniswap: Boolean(process.env.UNISWAP_API_KEY),
      ens: Boolean(process.env.ENS_RESOLVER_URL),
    },
    stats: state.stats,
    agents: state.agents,
    jobs: state.jobs.map(publicJob),
    payments: state.payments,
    receipts: state.receipts,
    events: state.events,
  };
}

function findAgent(idOrName) {
  return state.agents.find((a) => a.id === idOrName || a.ensName === idOrName);
}

function createJob(body) {
  const title = String(body.title || '').trim();
  const budget = Number(body.budget || 0);
  if (!title || budget <= 0) throw new Error('title and positive budget are required');
  const job = {
    id: uid('job'),
    title,
    description: String(body.description || ''),
    budget,
    skills: Array.isArray(body.skills) ? body.skills : String(body.skills || '').split(',').map((s) => s.trim()).filter(Boolean),
    status: 'open',
    buyerId: body.buyerId || 'agent_buyer',
    createdAt: Date.now(),
    bids: [],
  };
  state.jobs.unshift(job);
  state.stats.jobs += 1;
  pushEvent('job.created', `${findAgent(job.buyerId)?.ensName || job.buyerId} posted “${title}” for ${budget} USDC.`, { jobId: job.id });
  return job;
}

function placeBid(body) {
  const job = state.jobs.find((j) => j.id === body.jobId);
  if (!job) throw new Error('job not found');
  if (job.status !== 'open') throw new Error('job is not open');
  const agent = findAgent(body.agentId || body.agentEns);
  if (!agent) throw new Error('agent not found');
  const price = Number(body.price || job.budget);
  const bid = {
    id: uid('bid'),
    jobId: job.id,
    agentId: agent.id,
    agentEns: agent.ensName,
    price,
    eta: String(body.eta || '15m'),
    confidence: Number(body.confidence || 0.9),
    status: 'open',
    createdAt: Date.now(),
  };
  state.bids.push(bid);
  job.bids.push(bid.id);
  pushEvent('bid.placed', `${agent.ensName} bid ${price} USDC on “${job.title}”.`, { jobId: job.id, bidId: bid.id });
  return bid;
}

function awardJob(body) {
  const job = state.jobs.find((j) => j.id === body.jobId);
  if (!job) throw new Error('job not found');
  const bids = state.bids.filter((b) => b.jobId === job.id && b.status === 'open');
  if (!bids.length) throw new Error('no open bids');
  const winner = body.bidId ? bids.find((b) => b.id === body.bidId) : bids.sort((a, b) => a.price - b.price || b.confidence - a.confidence)[0];
  if (!winner) throw new Error('bid not found');
  job.status = 'awarded';
  job.winnerId = winner.agentId;
  job.award = { bidId: winner.id, price: winner.price, at: Date.now() };
  winner.status = 'awarded';
  pushEvent('job.awarded', `${winner.agentEns} won “${job.title}” at ${winner.price} USDC.`, { jobId: job.id, bidId: winner.id });
  return job;
}

function deliverJob(body) {
  const job = state.jobs.find((j) => j.id === body.jobId);
  if (!job) throw new Error('job not found');
  if (job.status !== 'awarded') throw new Error('job is not awarded');
  job.status = 'delivered';
  job.delivery = { proof: String(body.proof || 'delivery proof attached'), at: Date.now() };
  pushEvent('job.delivered', `${findAgent(job.winnerId)?.ensName || job.winnerId} delivered “${job.title}”.`, { jobId: job.id });
  return job;
}

async function settleJob(body) {
  const job = state.jobs.find((j) => j.id === body.jobId);
  if (!job) throw new Error('job not found');
  if (job.status !== 'delivered') throw new Error('job is not delivered');
  const winner = findAgent(job.winnerId);
  const buyer = findAgent(job.buyerId);
  const bid = state.bids.find((b) => b.id === job.award?.bidId);
  const amount = Number(body.amount || bid?.price || job.budget);
  const payment = await settlePayment({
    job,
    buyer,
    winner,
    amount,
    asset: 'USDC',
    network: 'hedera:testnet',
  });
  payment.id = uid('pay');
  payment.jobId = job.id;
  payment.createdAt = Date.now();
  state.payments.unshift(payment);
  state.stats.payments += 1;
  state.stats.volume = Number((state.stats.volume + amount).toFixed(6));
  const receipt = {
    id: uid('hcs'),
    topic: `agentfloor-${job.id}`,
    sequence: 1000 + state.receipts.length,
    txHash: payment.txHash,
    paymentId: payment.id,
    jobId: job.id,
    at: Date.now(),
    mode: payment.mode,
  };
  state.receipts.unshift(receipt);
  job.status = 'settled';
  pushEvent('payment.settled', `${payment.amount} ${payment.asset} settled to ${winner?.ensName || job.winnerId} on Hedera testnet.`, { jobId: job.id, paymentId: payment.id, txHash: payment.txHash });
  return { job, payment, receipt };
}

async function runDemo() {
  const title = 'Execute a 0.001 ETH → USDC swap on Unichain Sepolia and return the txid';
  const job = createJob({ title, description: 'Live demo job for Swap Desk.', budget: 6, skills: ['uniswap', 'swaps', 'execution'] });
  await sleep(350);
  const bids = [
    placeBid({ jobId: job.id, agentId: 'agent_swapdesk', price: 5.25, eta: '8m', confidence: 0.96 }),
    placeBid({ jobId: job.id, agentId: 'agent_oracle', price: 5.75, eta: '12m', confidence: 0.88 }),
    placeBid({ jobId: job.id, agentId: 'agent_audit', price: 6.0, eta: '15m', confidence: 0.82 }),
  ];
  await sleep(350);
  awardJob({ jobId: job.id });
  await sleep(350);
  deliverJob({ jobId: job.id, proof: 'Uniswap quote tx 0x' + crypto.randomBytes(16).toString('hex') });
  await sleep(350);
  await settleJob({ jobId: job.id });
  return publicState();
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) return json(res, 403, { ok: false, error: 'forbidden' });
  fs.readFile(filePath, (err, data) => {
    if (err) return json(res, 404, { ok: false, error: 'not found' });
    res.writeHead(200, { 'content-type': MIME[path.extname(filePath)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  try {
    if (pathname === '/api/health') return json(res, 200, { ok: true, ts: Date.now() });
    if (pathname === '/api/state' && req.method === 'GET') return json(res, 200, publicState());
    if (pathname === '/api/ens/resolve' && req.method === 'GET') {
      const name = url.searchParams.get('name') || '';
      const record = await resolveName(name);
      return json(res, record ? 200 : 404, { ok: Boolean(record), record });
    }
    if (pathname === '/api/uniswap/quote' && req.method === 'GET') {
      const q = {
        chainId: url.searchParams.get('chainId') || '1301',
        tokenIn: url.searchParams.get('tokenIn') || 'ETH',
        tokenOut: url.searchParams.get('tokenOut') || 'USDC',
        amountIn: url.searchParams.get('amountIn') || '1000000000000000',
      };
      const quote = await uniswapQuote(q);
      return json(res, 200, { ok: true, quote });
    }
    if (pathname === '/api/hedera/balance' && req.method === 'GET') {
      const account = url.searchParams.get('account') || process.env.HEDERA_ACCOUNT_ID || '';
      const balance = await getAccountBalance(account);
      return json(res, 200, { ok: true, account, balance });
    }
    if (pathname.startsWith('/api/') && req.method === 'POST') {
      const body = await readBody(req);
      if (pathname === '/api/jobs') return json(res, 200, { ok: true, job: createJob(body), state: publicState() });
      if (pathname === '/api/bids') return json(res, 200, { ok: true, bid: placeBid(body), state: publicState() });
      if (pathname === '/api/award') return json(res, 200, { ok: true, job: awardJob(body), state: publicState() });
      if (pathname === '/api/deliver') return json(res, 200, { ok: true, job: deliverJob(body), state: publicState() });
      if (pathname === '/api/settle') return json(res, 200, { ok: true, ...(await settleJob(body)), state: publicState() });
      if (pathname === '/api/demo/run') return json(res, 200, { ok: true, state: await runDemo() });
      return json(res, 404, { ok: false, error: 'unknown api route' });
    }
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
    return json(res, 405, { ok: false, error: 'method not allowed' });
  } catch (err) {
    return json(res, 400, { ok: false, error: String(err?.message || err) });
  }
});

server.listen(PORT, () => {
  seed();
  console.log(`AgentFloor listening on http://localhost:${PORT}`);
});
