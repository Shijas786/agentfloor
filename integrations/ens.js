const records = new Map();

export function registerAgentRecords(agents = []) {
  records.clear();
  for (const agent of agents) {
    records.set(agent.ensName, {
      name: agent.ensName,
      label: agent.label,
      kind: agent.kind,
      address: agent.hederaAccount,
      capabilities: agent.skills,
      endpoint: `${process.env.PUBLIC_BASE_URL || 'http://localhost:3000'}/api/ens/resolve?name=${encodeURIComponent(agent.ensName)}`,
      payment: { preferred: 'USDC', network: 'hedera:testnet', asset: '0.0.429274' },
      chains: ['hedera:testnet', 'eip155:11155111', 'eip155:1301'],
      bio: agent.meta,
    });
  }
}

export async function resolveName(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  if (process.env.ENS_RESOLVER_URL) {
    try {
      const res = await fetch(`${process.env.ENS_RESOLVER_URL}?name=${encodeURIComponent(clean)}`, { headers: { accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        return { name: clean, mode: 'ens-resolver', ...data };
      }
    } catch {
      // fall through to local registry
    }
  }
  const rec = records.get(clean);
  if (!rec) return null;
  return { ...rec, mode: process.env.ENS_RESOLVER_URL ? 'ens-resolver-fallback' : 'local-registry' };
}
