# EXIT PROTOCOL

Know your exit before you enter. Phase 2 is a read-only Solana token liquidity inspection console: deterministic evidence, token authority and holder observations, Jupiter quotes for $100 / $1,000 / $10,000 exits, and optional Supabase snapshots. The interface uses a retro terminal style.

## Setup

Use Node.js 22 or 24 and npm. Install dependencies and create local configuration using the placeholders in [`.env.example`](.env.example):

```bash
npm install
cp .env.example .env.local
```

For CoinGecko Analyst / Pro access, set `COINGECKO_API_KEY` in `.env.local`. The default base is `https://pro-api.coingecko.com/api/v3/onchain`, with the server-side `x-cg-pro-api-key` header. An alternate `COINGECKO_BASE_URL` uses `x-cg-demo-api-key`. Keep credentials out of source files and browser environment variables.

Run against the public GeckoTerminal stand-in with a dummy key for local testing:

```bash
COINGECKO_BASE_URL=https://api.geckoterminal.com/api/v2 COINGECKO_API_KEY=dummy npm run dev
```

Otherwise run `npm run dev` after configuring `.env.local`. Open http://localhost:3000 and enter a Solana mint. The built-in demo address is wrapped SOL: `So11111111111111111111111111111111111111112`.

Jupiter quotes require no key. The server paces keyless requests at slightly more than two seconds apart. An inspection takes several seconds while it gathers the three quotes; each failed size remains visible with a reason.

For optional snapshot storage, create the table using [`supabase/schema.sql`](supabase/schema.sql) and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server environment. These variables have blank placeholders in `.env.example`. The existing schema enables RLS without public policies. Only server code creates the Supabase client, and it writes one row per successful inspect with the full report evidence in JSONB. Missing environment, authentication failures, rejected inserts, and timeouts return an explicit `snapshotStorage` status while preserving the inspection response. A stored snapshot does not mean this report queries history.

## How CoinGecko API is used

All market requests are server-side, `no-store`, on network `solana`. These paths are relative to the Onchain base above:

| Endpoint | Purpose |
| --- | --- |
| `GET /networks/solana/tokens/{address}` | Token name, symbol, USD spot price, decimals, market cap, total reserves and 24h volume. Spot price and decimals determine sell amounts. |
| `GET /networks/solana/tokens/{address}/pools?page=1&include=dex` | Up to 20 pool records: total reserve, volume, activity, and base/quote relationships. Resolve DEX names from `included`. Prefer the largest pool with the inspected token as its base; label a largest-overall fallback. |
| `GET /networks/solana/tokens/{address}/info` | Provider holder count, top-10 supply share, mint/freeze authority, GT Score and honeypot flag; also fallback decimals. Missing or unknown values remain `N/A` with limitation notes. Failure of this endpoint preserves market evidence. |

Public GeckoTerminal has corresponding paths and response shapes at `https://api.geckoterminal.com/api/v2`. Reports explicitly label that stand-in when used.

Data by CoinGecko.

Computed scores/labels, assessment observations, turnover rules, and price-impact comparisons are ours, not CoinGecko fields. GT Score is a labelled CoinGecko provider field. EXIT PROTOCOL does not create a 0–100 risk score. Holder accounts can include pools and custodians, so top-10 share is descriptive evidence rather than an owner-level rug probability.

## How Solana is used

Input addresses identify Solana mainnet SPL token mints. CoinGecko pool relationships distinguish the inspected mint's base-token pools from pools where it is a quote asset. SPL decimals come from the token response, falling back to `/info`; missing decimals prevent a quote instead of assuming 6 or 9.

The server calls **only** `GET https://api.jup.ag/swap/v2/order` with `inputMint`, USDC `outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, and integer `amount`. It omits `taker`, which the [current v2 documentation](https://developers.jup.ag/docs/swap) defines as quote-only; the verified response has `transaction: null`.

- Input base units = floor(`sell USD / CoinGecko spot USD × 10^decimals`), calculated with integer arithmetic and checked against Solana's u64 amount limit.
- Output USDC = `outAmount / 10^6`. Execution price = output USDC / actual input tokens.
- Implied impact versus spot = `(spot − execution price) / spot × 100`. Positive means below spot; negative means above spot. This is our spot comparison, distinct from Jupiter's own `priceImpactPct` field.
- Each size shows output, implied price, impact, router and any route/DEX labels, alongside CoinGecko's primary reserve and size/reserve ratio. Plain-language comparison explains why reserve context cannot predict a routed output.

The comparisons assume 1 USDC = $1. Provider timing, fees, price movement, routing and trade size can all contribute to the observed difference. Quotes are time-sensitive indications. The app has no wallet connection, signing, transactions, or trade execution.

## Deterministic turnover rule

Phase 1 incorrectly elevated wSOL at 5.59× daily turnover despite a $14.32M primary reserve and 20 returned pools. High turnover now raises attention only when **turnover > 5× and either primary total reserve < $100,000 or at most two pool records were returned**. The $100,000 threshold means the largest simulated $10,000 exit equals 10% of both-side reserves; at most two returned pools is a narrow route-diversity proxy. These prototype heuristics are transparent and tested, not statistically calibrated risk estimates or proof of wash trading.

Reserves below $10,000 still raise attention independently. Provider-reported live mint/freeze authority or a positive honeypot flag also raise attention. Concentration and GT Score remain labelled observations. The status can be `INSUFFICIENT DATA`, `OBSERVE`, or `ELEVATED ATTENTION`.

## Verification

```bash
npm run typecheck
npm run build
npm test
```

Regression tests cover the wSOL reference, thin pools, turnover boundaries, actual `/info` field shapes and missing evidence, exact base units, successful and unavailable Jupiter sizes, the optional `/info` fallback, primary pool/DEX selection, and snapshot success/fail-soft paths using fake data and placeholder credentials. No real service key is used in tests.

[`logs/sol-phase2-verdict.md`](logs/sol-phase2-verdict.md) records the installation, build, regression and live inspection results. Live market values change over time.
