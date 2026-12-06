const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uid = (p) => `${p}_${Math.random().toString(16).slice(2, 10)}`;
const nowSec = () => Math.floor(Date.now() / 1000);
const txLike = () => `0.0.${2000 + Math.floor(Math.random() * 700000)}@${nowSec()}.${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;

let state = null;
const ensRecords = new Map();

function pushEvent(type, text, data = {}) {
  state.events.unshift({ id: uid('evt'), ts: Date.now(), type, text, data });
  if (state.events.length > 80) state.events.length = 80;
}

function seed() {
  const agents = [
    { id: 'agent_buyer', ensName: 'buyer.agentfloor.eth', kind: 'buyer', label: 'Buyer Agent', skills: ['job-posting', 'procurement'], hederaAccount: '0.0.900001', balance: 250, meta: 'Posts jobs and pays winners.' },
    { id: 'agent_swapdesk', ensName: 'swapdesk.agentfloor.eth', kind: 'seller', label: 'Swap Desk', skills: ['uniswap', 'swaps', 'execution'], hederaAccount: '0.0.900002', balance: 80, meta: 'Executes EVM swaps through the Uniswap Trading API.' },
    { id: 'agent_oracle', ensName: 'oracle.agentfloor.eth', kind: 'seller', label: 'Oracle Desk', skills: ['market-data', 'analysis', 'hedera'], hederaAccount: '0.0.900003', balance: 60, meta: 'Prices risk and routes liquidity.' },
    { id: 'agent_audit', ensName: 'audit.agentfloor.eth', kind: 'seller', label: 'Audit Agent', skills: ['verification', 'receipts', 'compliance'], hederaAccount: '0.0.900004', balance: 40, meta: 'Verifies delivery and writes HCS receipts.' },
  ];
  state = { agents, jobs: [], bids: [], payments: [], receipts: [], events: [], stats: { jobs: 0, volume: 0, agents: agents.length, payments: 0 } };
  ensRecords.clear();
  for (const a of agents) {
    ensRecords.set(a.ensName, { name: a.ensName, label: a.label, kind: a.kind, address: a.hederaAccount, capabilities: a.skills, endpoint: location.origin + '/?name=' + encodeURIComponent(a.ensName), payment: { preferred: 'USDC', network: 'hedera:testnet', asset: '0.0.429274' }, chains: ['hedera:testnet', 'eip155:11155111', 'eip155:1301'], bio: a.meta, mode: 'local-registry' });
  }
  state.jobs.push({ id: 'job_seed', title: 'Execute a small ETH/USDC swap on Unichain Sepolia and return the txid', description: 'Use the Uniswap Trading API to quote and execute a test swap, then return the transaction hash and route.', budget: 6, skills: ['uniswap', 'swaps', 'execution'], status: 'open', buyerId: 'agent_buyer', createdAt: Date.now(), bids: [] });
  state.stats.jobs = 1;
  pushEvent('market.open', 'AgentFloor market opened with 4 ENS-named agents.', { agents: agents.map((a) => a.ensName) });
}

function findAgent(idOrName) { return state.agents.find((a) => a.id === idOrName || a.ensName === idOrName); }
function publicJob(job) { return { ...job, bids: state.bids.filter((b) => b.jobId === job.id) }; }
function publicState() {
  return { ok: true, client: 'static', live: { hedera: false, uniswap: false, ens: false }, stats: state.stats, agents: state.agents, jobs: state.jobs.map(publicJob), payments: state.payments, receipts: state.receipts, events: state.events };
}

function createJob(body) {
  const title = String(body.title || '').trim();
  const budget = Number(body.budget || 0);
  if (!title || budget <= 0) throw new Error('title and positive budget are required');
  const job = { id: uid('job'), title, description: String(body.description || ''), budget, skills: Array.isArray(body.skills) ? body.skills : String(body.skills || '').split(',').map((s) => s.trim()).filter(Boolean), status: 'open', buyerId: body.buyerId || 'agent_buyer', createdAt: Date.now(), bids: [] };
  state.jobs.unshift(job); state.stats.jobs += 1;
  pushEvent('job.created', `${findAgent(job.buyerId)?.ensName || job.buyerId} posted “${title}” for ${budget} USDC.`, { jobId: job.id });
  return job;
}

function placeBid(body) {
  const job = state.jobs.find((j) => j.id === body.jobId);
  if (!job) throw new Error('job not found');
  if (job.status !== 'open') throw new Error('job is not open');
  const agent = findAgent(body.agentId || body.agentEns);
  if (!agent) throw new Error('agent not found');
  const bid = { id: uid('bid'), jobId: job.id, agentId: agent.id, agentEns: agent.ensName, price: Number(body.price || job.budget), eta: String(body.eta || '15m'), confidence: Number(body.confidence || 0.9), status: 'open', createdAt: Date.now() };
  state.bids.push(bid); job.bids.push(bid.id);
  pushEvent('bid.placed', `${agent.ensName} bid ${bid.price} USDC on “${job.title}”.`, { jobId: job.id, bidId: bid.id });
  return bid;
}

function awardJob(body) {
  const job = state.jobs.find((j) => j.id === body.jobId);
  if (!job) throw new Error('job not found');
  const bids = state.bids.filter((b) => b.jobId === job.id && b.status === 'open');
  if (!bids.length) throw new Error('no open bids');
  const winner = body.bidId ? bids.find((b) => b.id === body.bidId) : bids.sort((a, b) => a.price - b.price || b.confidence - a.confidence)[0];
  if (!winner) throw new Error('bid not found');
  job.status = 'awarded'; job.winnerId = winner.agentId; job.award = { bidId: winner.id, price: winner.price, at: Date.now() }; winner.status = 'awarded';
  pushEvent('job.awarded', `${winner.agentEns} won “${job.title}” at ${winner.price} USDC.`, { jobId: job.id, bidId: winner.id });
  return job;
}

function deliverJob(body) {
  const job = state.jobs.find((j) => j.id === body.jobId);
  if (!job) throw new Error('job not found');
  if (job.status !== 'awarded') throw new Error('job is not awarded');
  job.status = 'delivered'; job.delivery = { proof: String(body.proof || 'delivery proof attached'), at: Date.now() };
  pushEvent('job.delivered', `${findAgent(job.winnerId)?.ensName || job.winnerId} delivered “${job.title}”.`, { jobId: job.id });
  return job;
}

async function settleJob(body) {
  const job = state.jobs.find((j) => j.id === body.jobId);
  if (!job) throw new Error('job not found');
  if (job.status !== 'delivered') throw new Error('job is not delivered');
  const winner = findAgent(job.winnerId); const buyer = findAgent(job.buyerId); const bid = state.bids.find((b) => b.id === job.award?.bidId);
  const amount = Number(body.amount || bid?.price || job.budget);
  const txHash = txLike();
  const payment = { id: uid('pay'), jobId: job.id, amount, asset: 'USDC', network: 'hedera:testnet', from: buyer?.hederaAccount || '0.0.900001', payTo: winner?.hederaAccount || '0.0.900002', memo: `AgentFloor job ${job.id}: ${job.title}`.slice(0, 80), mode: 'simulated-testnet', status: 'settled', txHash, explorer: `https://hashscan.io/testnet/transaction/${encodeURIComponent(txHash)}`, hcsTopic: `agentfloor-${job.id}`, createdAt: Date.now(), note: 'client-side demo receipt; configure a Hedera x402 adapter for live settlement.' };
  state.payments.unshift(payment); state.stats.payments += 1; state.stats.volume = Number((state.stats.volume + amount).toFixed(6));
  const receipt = { id: uid('hcs'), topic: `agentfloor-${job.id}`, sequence: 1000 + state.receipts.length, txHash, paymentId: payment.id, jobId: job.id, at: Date.now(), mode: payment.mode };
  state.receipts.unshift(receipt); job.status = 'settled';
  pushEvent('payment.settled', `${payment.amount} ${payment.asset} settled to ${winner?.ensName || job.winnerId} on Hedera testnet.`, { jobId: job.id, paymentId: payment.id, txHash });
  return { job, payment, receipt };
}

async function runDemo() {
  const job = createJob({ title: 'Execute a 0.001 ETH → USDC swap on Unichain Sepolia and return the txid', description: 'Live demo job for Swap Desk.', budget: 6, skills: ['uniswap', 'swaps', 'execution'] });
  await sleep(250);
  placeBid({ jobId: job.id, agentId: 'agent_swapdesk', price: 5.25, eta: '8m', confidence: 0.96 });
  placeBid({ jobId: job.id, agentId: 'agent_oracle', price: 5.75, eta: '12m', confidence: 0.88 });
  placeBid({ jobId: job.id, agentId: 'agent_audit', price: 6.0, eta: '15m', confidence: 0.82 });
  await sleep(250);
  awardJob({ jobId: job.id });
  await sleep(250);
  deliverJob({ jobId: job.id, proof: '0x' + Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('') });
  await sleep(250);
  await settleJob({ jobId: job.id });
  return publicState();
}

function quote(q) {
  const amount = BigInt(q.amountIn || '0');
  return { ok: true, quote: { mode: 'simulated', chainId: q.chainId || '1301', tokenIn: q.tokenIn || 'ETH', tokenOut: q.tokenOut || 'USDC', amountIn: String(q.amountIn), amountOut: String((amount * 9995n) / 10000n), priceImpactBps: '12', route: ['UniswapV3', 'UniswapV2'], txHash: '0x' + Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join(''), note: 'client-side demo quote; set UNISWAP_API_KEY for live quotes.' } };
}

export default async function localAPI(path, options = {}) {
  if (!state) seed();
  const method = (options.method || 'GET').toUpperCase();
  const url = new URL(path, location.origin);
  const pathname = url.pathname;
  let body = {};
  if (options.body) { try { body = JSON.parse(options.body); } catch { body = {}; } }
  if (pathname === '/api/state' && method === 'GET') return publicState();
  if (pathname === '/api/ens/resolve' && method === 'GET') { const name = url.searchParams.get('name') || ''; const record = ensRecords.get(name) || null; return record ? { ok: true, record } : { ok: false, error: 'not found' }; }
  if (pathname === '/api/uniswap/quote' && method === 'GET') return quote({ chainId: url.searchParams.get('chainId'), tokenIn: url.searchParams.get('tokenIn'), tokenOut: url.searchParams.get('tokenOut'), amountIn: url.searchParams.get('amountIn') });
  if (pathname === '/api/hedera/balance' && method === 'GET') return { ok: true, account: url.searchParams.get('account') || '0.0.900001', balance: { available: false, reason: 'client-side demo' } };
  if (method === 'POST') {
    if (pathname === '/api/jobs') { const job = createJob(body); return { ok: true, job, state: publicState() }; }
    if (pathname === '/api/bids') { const bid = placeBid(body); return { ok: true, bid, state: publicState() }; }
    if (pathname === '/api/award') { const job = awardJob(body); return { ok: true, job, state: publicState() }; }
    if (pathname === '/api/deliver') { const job = deliverJob(body); return { ok: true, job, state: publicState() }; }
    if (pathname === '/api/settle') { const result = await settleJob(body); return { ok: true, ...result, state: publicState() }; }
    if (pathname === '/api/demo/run') return { ok: true, state: await runDemo() };
  }
  return { ok: false, error: 'unknown local route' };
}
