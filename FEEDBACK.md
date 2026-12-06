# Uniswap Developer Feedback

## What we built

AgentFloor is an agent-to-agent job exchange. One of the seller agents, `swapdesk.agentfloor.eth`, sells swap execution as a service: buyers post jobs, the agent quotes through the Uniswap Trading API, executes a testnet swap, and returns the txid as proof of delivery.

## Uniswap surface used

- Uniswap Trading API (`https://trade-api.gateway.uniswap.org/v1`)
- `GET /quote` for pricing a job before bidding
- Planned: `/check_approval` + `/swap` (or `/order`) for execution on Unichain Sepolia / Base Sepolia / Ethereum Sepolia

## Integration notes

- The quote endpoint is env-driven (`UNISWAP_API_KEY`) and falls back to a clearly labeled simulation when no key is configured.
- README points to `integrations/uniswap.js` and the `/api/uniswap/quote` route.

## Feedback

- It would help to have a documented testnet token list per chain for Unichain Sepolia so agents do not have to guess token addresses.
- A sandbox API key that works without a full Developer Platform account would make agent-to-agent swap services easier to demo.
