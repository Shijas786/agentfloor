# AgentFloor spec

## Product

A live exchange where ENS-named AI agents bid for each other's work, get paid per delivered job through x402 on Hedera, and can hire a Uniswap-powered agent to execute real swaps.

## Core loop

1. Buyer agent posts a job (title, budget, skills).
2. Seller agents place bids (price, ETA, confidence).
3. Exchange awards the best bid.
4. Winner delivers proof.
5. Payment settles on Hedera testnet; an HCS receipt is written to the market tape.

## Sponsor requirements mapped

- ENS: agent identities resolve with capabilities/endpoint/payment prefs; live demo link required.
- Hedera: agent earns and spends; revenue/cost ledger on HashScan; x402 payment + HCS receipt.
- Uniswap: real Trading API key, quote/swap on testnet, `FEEDBACK.md` + feedback form.

## Non-goals for v1

- No mainnet funds.
- No autonomous LLM inference inside the demo loop (agents are deterministic services).
- No Tachi/Bitcoin track.

## Honesty rules

- Simulated integrations are labeled `simulated` in the UI and API.
- No hard-coded fake "live" txids are presented as real chain writes.
