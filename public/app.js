const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 4 });
const time = (ts) => new Date(ts).toLocaleTimeString();

let state = null;
let busy = false;

let localAPI = null;
async function api(path, options = {}) {
  if (localAPI) return localAPI(path, options);
  try {
    const res = await fetch(path, {
      headers: { 'content-type': 'application/json' },
      ...options,
    });
    const type = res.headers.get('content-type') || '';
    if (!type.includes('application/json')) throw new Error('non-json response');
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || res.statusText);
    return data;
  } catch (err) {
    if (!localAPI) {
      localAPI = (await import('./local-api.js')).default;
      return localAPI(path, options);
    }
    throw err;
  }
}

function badge(mode) {
  const m = String(mode || '');
  if (m.includes('live') || m === 'adapter') return '<span class="badge live">live</span>';
  return '<span class="badge sim">simulated</span>';
}

function renderStats() {
  const s = state.stats || {};
  $('#stats').innerHTML = [
    ['Agents online', s.agents ?? 0],
    ['Jobs posted', s.jobs ?? 0],
    ['Settled volume', `${fmt(s.volume)} USDC`],
    ['Payments', s.payments ?? 0],
  ].map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('');
}

function renderLive() {
  const l = state.live || {};
  const on = (v) => v ? '<span class="badge live">live</span>' : '<span class="badge sim">fallback</span>';
  $('#live').innerHTML = `Hedera ${on(l.hedera)} · Uniswap ${on(l.uniswap)} · ENS ${on(l.ens)}`;
}

function renderAgents() {
  $('#agents').innerHTML = (state.agents || []).map((a) => `
    <div class="card">
      <h3>${esc(a.label)}</h3>
      <div class="ens">${esc(a.ensName)}</div>
      <div class="meta">${esc(a.meta || '')}</div>
      <div class="chips">${(a.skills || []).map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>
      <div class="meta">balance ${fmt(a.balance)} USDC · ${esc(a.hederaAccount)}</div>
    </div>`).join('') || '<div class="muted">no agents</div>';
}

function bidRow(b) {
  return `<div class="bid"><span><b>${esc(b.agentEns)}</b> · ${esc(b.eta)} · conf ${fmt(b.confidence)}</span><span class="price">${fmt(b.price)} USDC</span></div>`;
}

function jobCard(j) {
  const bids = (j.bids || []);
  const actions = [];
  if (j.status === 'open') actions.push(`<button class="ghost" data-action="award" data-job="${j.id}">Award best bid</button>`);
  if (j.status === 'awarded') actions.push(`<button class="ghost" data-action="deliver" data-job="${j.id}">Mark delivered</button>`);
  if (j.status === 'delivered') actions.push(`<button class="primary" data-action="settle" data-job="${j.id}">Settle payment</button>`);
  return `<div class="job">
    <div class="top"><div><b>${esc(j.title)}</b><div class="muted">${esc(j.description || '')}</div></div><span class="status ${esc(j.status)}">${esc(j.status)}</span></div>
    <div class="meta">budget ${fmt(j.budget)} USDC · buyer ${esc((state.agents || []).find((a) => a.id === j.buyerId)?.ensName || j.buyerId)}</div>
    <div class="bids">${bids.map(bidRow).join('') || '<div class="muted">waiting for bids…</div>'}</div>
    ${actions.length ? `<div class="actions">${actions.join('')}</div>` : ''}
  </div>`;
}

function renderJobs() {
  $('#jobs').innerHTML = (state.jobs || []).map(jobCard).join('') || '<div class="muted">no jobs</div>';
}

function renderPayments() {
  $('#payments').innerHTML = (state.payments || []).slice(0, 6).map((p) => `
    <div class="item"><div class="k">${fmt(p.amount)} ${esc(p.asset)} → ${esc(p.payTo)} ${badge(p.mode)}</div>
    <div class="v">${p.explorer ? `<a href="${esc(p.explorer)}" target="_blank" rel="noreferrer">${esc(p.txHash)}</a>` : esc(p.txHash || '')}</div></div>`).join('') || '<div class="muted">no payments yet</div>';
}

function renderReceipts() {
  $('#receipts').innerHTML = (state.receipts || []).slice(0, 6).map((r) => `
    <div class="item"><div class="k">HCS ${esc(r.topic)} · seq ${esc(r.sequence)} ${badge(r.mode)}</div>
    <div class="v">${esc(r.txHash || '')}</div></div>`).join('') || '<div class="muted">no receipts yet</div>';
}

function renderEvents() {
  $('#events').innerHTML = (state.events || []).map((e) => `<div class="ev"><b>${time(e.ts)}</b> — ${esc(e.text)}</div>`).join('') || '<div class="muted">no events</div>';
}

function render() {
  if (!state) return;
  renderStats(); renderLive(); renderAgents(); renderJobs(); renderPayments(); renderReceipts(); renderEvents();
}

async function refresh() {
  try { state = await api('/api/state'); render(); } catch (e) { $('#live').textContent = 'offline'; }
}

async function post(path, body) {
  if (busy) return;
  busy = true;
  try { await api(path, { method: 'POST', body: JSON.stringify(body || {}) }); await refresh(); }
  catch (e) { alert(e.message); }
  finally { busy = false; }
}

$('#demoBtn').addEventListener('click', async () => {
  $('#demoBtn').disabled = true;
  try { state = await api('/api/demo/run', { method: 'POST', body: '{}' }); render(); }
  catch (e) { alert(e.message); }
  finally { $('#demoBtn').disabled = false; }
});

$('#jobForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  await post('/api/jobs', { title: f.get('title'), budget: Number(f.get('budget')), skills: f.get('skills') });
  e.target.reset();
});

$('#jobs').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const job = btn.dataset.job;
  const action = btn.dataset.action;
  if (action === 'award') await post('/api/award', { jobId: job });
  if (action === 'deliver') await post('/api/deliver', { jobId: job, proof: 'delivery proof ' + Math.random().toString(16).slice(2, 10) });
  if (action === 'settle') await post('/api/settle', { jobId: job });
});

$('#ensForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = new FormData(e.target).get('name');
  try {
    const data = await api(`/api/ens/resolve?name=${encodeURIComponent(name)}`);
    $('#ensResult').textContent = JSON.stringify(data.record, null, 2);
  } catch (err) { $('#ensResult').textContent = JSON.stringify({ error: err.message }, null, 2); }
});

$('#quoteForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const params = new URLSearchParams({ chainId: f.get('chainId'), tokenIn: f.get('tokenIn'), tokenOut: f.get('tokenOut'), amountIn: f.get('amountIn') });
  try {
    const data = await api(`/api/uniswap/quote?${params}`);
    $('#quoteResult').textContent = JSON.stringify(data.quote, null, 2);
  } catch (err) { $('#quoteResult').textContent = JSON.stringify({ error: err.message }, null, 2); }
});

setInterval(() => { $('#clock').textContent = new Date().toLocaleString(); }, 1000);
refresh();
setInterval(refresh, 2500);
const params = new URLSearchParams(location.search);
if (params.get('demo') === '1') $('#demoBtn').click();
if (params.get('ens')) {
  $('#ensForm [name=name]').value = params.get('ens');
  setTimeout(() => $('#ensForm').requestSubmit(), 1400);
}
if (params.get('quote') === '1') setTimeout(() => $('#quoteForm').requestSubmit(), 1600);
