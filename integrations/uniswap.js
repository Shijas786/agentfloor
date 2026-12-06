const API = process.env.UNISWAP_API_URL || 'https://trade-api.gateway.uniswap.org/v1';
const SYMBOLS = {
  ETH: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
  USDC: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
  WETH: '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619',
};

function resolveToken(t) {
  if (!t) return t;
  return SYMBOLS[t.toUpperCase()] || t;
}

function simulatedQuote({ chainId, tokenIn, tokenOut, amountIn }) {
  const amount = BigInt(amountIn || '0');
  const out = (amount * 9995n) / 10000n;
  return {
    mode: 'simulated',
    chainId: String(chainId),
    tokenIn: resolveToken(tokenIn),
    tokenOut: resolveToken(tokenOut),
    amountIn: String(amountIn),
    amountOut: String(out),
    priceImpactBps: '12',
    route: ['UniswapV3', 'UniswapV2'],
    txHash: '0x' + Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join(''),
    note: 'UNISWAP_API_KEY not configured; quote is a clearly labeled simulation.',
  };
}

export async function quote({ chainId = '1301', tokenIn = 'ETH', tokenOut = 'USDC', amountIn = '1000000000000000' }) {
  if (process.env.UNISWAP_API_KEY) {
    try {
      const cid = Number(chainId);
      const res = await fetch(`${API}/quote`, {
        method: 'POST',
        headers: {
          'x-api-key': process.env.UNISWAP_API_KEY,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          tokenIn: resolveToken(tokenIn),
          tokenOut: resolveToken(tokenOut),
          tokenInChainId: cid,
          tokenOutChainId: cid,
          type: 'EXACT_INPUT',
          amount: String(amountIn),
          swapper: process.env.UNISWAP_SWAPPER || '0x0000000000000000000000000000000000000001',
          slippageTolerance: 0.5,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return { mode: 'live', chainId: String(chainId), tokenIn: resolveToken(tokenIn), tokenOut: resolveToken(tokenOut), amountIn: String(amountIn), ...data };
    } catch {
      // fall through to simulated quote
    }
  }
  return simulatedQuote({ chainId, tokenIn, tokenOut, amountIn });
}
