# EXIT PROTOCOL

Know your exit before you enter. A read-only forensic terminal and risk monitor for Solana token exits. Investigate the evidence, request indicative USDC exit quotes, then compare observations for deterioration. No EXIT PROTOCOL risk score is calculated.

## Investigation flow

1. **INSPECT** — paste a mint; gather CoinGecko token, pool, holder, authority, and market evidence. Relative reserve bars keep pool context visible with the **both sides** qualifier beside the number.
2. **STRESS TEST** — Jupiter quote-only requests for $100 / $1,000 / $10,000 inputs valued at CoinGecko spot. Each size shows availability, output, route evidence, and **Difference vs CoinGecko spot**, with absolute **above/below** wording.
3. **ASSESSMENT** — OBSERVE / ELEVATED ATTENTION / INSUFFICIENT DATA, headline, prominent **QUOTE HEALTH** for each exit size, **Evidence detected**, and plain-language **Interpretation**. Expand the observations for sources and limitations.
4. **MONITOR** — shared watchlist, latest check time, last two stored observations, and PREVIOUS / CURRENT values side by side. **Check now** visibly requests a new check, subject to the cache and shared cooldown.
5. **ALERT** — recorded deterioration with reasons, interpretation, and the precise previous/current pair. Price movement alone never creates an alert. Alerts appear in this page; no email or push delivery is implemented.

The INSPECT dossier has sticky **OVERVIEW / POOL EVIDENCE / DATA NOTES** tabs. They organize inspection evidence; the five investigation steps remain visible in order. Use Left/Right or Home/End when a tab has focus. Below 700px, the full pool ledger uses cards with the same pool, DEX, reserve, and volume evidence; primary metrics and holder/authority facts use two columns. Assessment observations are numbered. Snapshot status stays outside the tab panels, and Jupiter stress tests, watchlist, comparisons, and alerts retain their own sections.

The overview pins the primary pool first, followed by up to five other pools; its bars scale against the largest shown reserve. The full ledger retains all returned pools in their original order. **LOAD wSOL / BLESS / POPCAT** fill the mint input without bundled market figures. [DEMO.md](DEMO.md) records the 2026-12-09 08:33–08:35 UTC BLESS/POPCAT observations and the clearly labelled controlled deterioration route. The [demo video](docs/demo-video.mp4) records that route; the [shot list](DEMO-VIDEO-SHOTLIST.md) documents its clicks and narration.

## Demo video

[Demo video](docs/demo-video.mp4) (1440×900, H.264 + AAC, 2:32): a real screen recording of the live app following [DEMO-VIDEO-SHOTLIST.md](DEMO-VIDEO-SHOTLIST.md) — BLESS → POPCAT → controlled deterioration receipt. The narration was written from the recorded frames, so its figures match the on-screen observations exactly (BLESS 2026-12-09 08:33:37 UTC, POPCAT 2026-12-09 08:35:00 UTC). A legibility zoom was applied during recording; the AGENT INTERPRETATION panel is shown for both tokens (BLESS pre-warmed with a verified comparison sentence — "A 10,000 exit size is larger than the 4,622.02 primary reserve" — POPCAT synthesized live).

## Screenshots

Live-token captures show timestamped observations; re-verify the values before relying on them. The deterioration proof is a controlled fixture.

![wSOL overview with the observation timestamp, both-sides primary reserve, and pinned primary pool row.](docs/screenshots/01-wsol-overview.png)
![wSOL full pool ledger showing returned pool addresses, DEX labels, reserves, and volumes.](docs/screenshots/02-wsol-pool-evidence.png)
![Reverified BLESS exit quotes and assessment, with QUOTE HEALTH distinct from structural status.](docs/screenshots/03-bless-exit-assessment.png)
![Reverified POPCAT exit quotes and assessment, with its timestamp and spot-difference wording.](docs/screenshots/04-popcat-exit-assessment.png)
![Controlled fixture, not live market data: $12,000 to $8,000 same-pool reserve change and the three alert rules.](docs/screenshots/05-controlled-deterioration.png)
![wSOL overview at 390px with readable sticky evidence tabs and two-column primary facts.](docs/screenshots/06-mobile-wsol-390.png)
![wSOL pool evidence at 390px showing readable pool cards and reserve/volume facts.](docs/screenshots/07-mobile-pool-cards-390.png)

## Market-cap test categories

**Market cap is a grouping only, never a direct liquidity indicator. Categories do not rank tokens or assign a score.** Every new inspection includes `marketCapTier`, computed only from the already-returned CoinGecko `token.marketCapUsd`. The API report, mint-cache replay, and existing snapshot `evidence` JSON carry the tag; no extra request, storage column, or migration is required. Monitoring snapshots also carry the category, while assessment and alert rules keep using their existing evidence.

| Market-cap tier | Exact USD interval |
| --- | --- |
| `<$100K` | 0 ≤ market cap < 100,000 |
| `$100K–$500K` | 100,000 ≤ market cap < 500,000 |
| `$500K–$1M` | 500,000 ≤ market cap < 1,000,000 |
| `$1M–$5M` | 1,000,000 ≤ market cap < 5,000,000 |
| `$5M–$10M` | 5,000,000 ≤ market cap < 10,000,000 |
| `$10M–$50M` | 10,000,000 ≤ market cap ≤ 50,000,000 |
| `>$50M` | market cap > 50,000,000 |
| `unknown` | Missing/null, non-finite, or negative market cap; never inferred from price, reserves, volume, or fully diluted valuation. |

The **MARKET CAP COMPARISON** strip is labelled **test-category distribution** and highlights only the current inspection's tier. Other categories have no test history shown; an unknown tier highlights none. It reads the report already on the page and performs no fetch or history read. It does not claim completion of the coordinator's multi-token demo matrix. Previously stored evidence may predate the tier field; it is not backfilled by this change.

## Setup and storage migration

Use Node.js 22 or 24, `npm install`, and the placeholders in [`.env.example`](.env.example). Configure the existing **server-only** variables `COINGECKO_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` in the runtime environment. Never use browser/public variables for service credentials. `npm run dev` starts the console; `npm run build && npm run start` serves production locally.

For a clean checkout and offline verification:

```bash
git clone https://github.com/ZyeL13/exit-protocol.git
cd exit-protocol
npm install
npm run typecheck
COINGECKO_API_KEY=placeholder SUPABASE_URL=https://placeholder.invalid SUPABASE_SERVICE_ROLE_KEY=placeholder npm run build
npm test
```

The placeholder values above are sufficient for compilation and offline tests. Running an inspection requires a working provider configuration; production monitoring also requires working Supabase configuration and the migration below. Supply runtime values through the server environment or an ignored `.env.local` based on `.env.example`.

**Run the entire [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor before testing monitoring.** `token_snapshots` already exists. Phase 3 adds `watched_tokens`, `watch_alerts`, a singleton `watch_control` gate, a snapshot-lock trigger, and three service-role RPCs. New watch tables do **not** exist until this migration is applied. RLS remains enabled without public policies; RPC execution is revoked from public/anon/authenticated roles.

Inspection storage is **eventual and fails soft**. A cold inspect with storage configured returns `snapshotStorage.status: "queued"` as soon as evidence, quotes, and assessment are ready. Next.js `after()` starts the insert **after the response closes**. Queued confirms registration, not a stored row; the response does not later change to `stored`. A missing storage configuration returns `skipped`, and a registration failure returns `failed` without delaying the evidence. Write failures are logged server-side with safe mint/timestamp and storage-status metadata. A **cache hit never queues or inserts another snapshot**. Names and symbols are truncated to 100 characters before rendering and storage. Configuration details stay in server logs; client errors contain generic service messages.

The installed Next.js **15.5.29** exports `after()` from `next/server`; its callback is registered with the request's `waitUntil` and runs on response close. This is the only background persistence mechanism. If Vercel terminates or freezes the instance before the callback runs or completes, the snapshot may not land. Executed write failures are logged; an instance stopped before execution cannot log or retry. There is no durable retry queue. The coordinator must verify row landing by mint and `inspected_at`, including on Vercel after deployment. **`after()` does not extend the 10-second function duration limit.**

Monitoring uses durable storage when configured. A storage/schema failure is an explicit error and never silently switches modes. When **both storage variables are absent and NODE_ENV is not production**, a labelled **local fallback** uses volatile process memory: two watch slots, up to two observations per mint (64-mint history cap), and 50 alert records. It is isolated per process and lost on restart. Production requires working storage for monitoring. The UI and API expose their storage mode.

The watchlist is shared by visitors. Two active mints are permitted, enforced atomically in the database. There is no account model or removal API in this phase; the coordinator can set `active=false` in the SQL Editor to free a slot.

## APIs and reliability

| Endpoint | Behavior |
| --- | --- |
| `POST /api/inspect` | JSON `{ "address": "<Solana mint>" }`; full evidence and three quote sizes, snapshot `queued` for writing after response close (or explicit `skipped` / `failed`). |
| `POST /api/watch` | Same validated mint body; add/reactivate a shared watch. An already active mint succeeds without duplication. Full capacity is HTTP 409. |
| `GET /api/watch` | Up to two watched mints with latest status, last check, last two observations, comparisons, and latest 50 alerts. No market-data reads. |
| `POST /api/watch/check` | Check every active watched mint, compare stored observations, commit a new snapshot and alerts in one transaction per mint. No body is required. |
| `GET /api/watch/cron` | Daily Vercel Cron adapter to the same bounded check implementation. The manual API remains POST. |

All endpoints use `no-store` responses. Invalid/non-JSON POST bodies and invalid base58 input return HTTP 400. Typed not-found errors map to 404. Inspection timeout returns JSON HTTP 408 with **"Inspection timed out, retry shortly."** instead of waiting for a platform 504.

An inspect/check has **one 9,000 ms response budget**, including queue waits, upstream reads, and synchronous watch commits. The inspect snapshot insert is outside this response budget and critical path. All three CoinGecko reads start together and each uses at most 8,000 ms. Jupiter quotes start as soon as the token response supplies spot price and decimals, while pools and optional `/info` continue concurrently. Only missing token decimals require waiting for the `/info` fallback. Each Jupiter request uses at most **3,000 ms**, with starts paced **2,100 ms** apart through the shared queue. Complete pool evidence is attached to the quotes before assessment and snapshot queuing. `maxDuration` remains **10 seconds**.

Storage uses its **enclosing budget signal only**, with no shorter per-fetch timeout. The `after()` callback creates a fresh 9,000 ms budget so the completed response's aborted signal cannot cancel its insert; the platform's shared 10-second cap may end it sooner. Watch reads and commits keep the original response budget signal. An offline probe of a 3,500 ms storage override reproduced a retry: the installed Supabase client did not recognize the hidden `TimeoutError` as cancellation and settled at 4,530 ms despite a 3,800 ms parent abort. With the override removed, actual client builders settled at about 3,500 ms when a parent controller aborted at 3,500 ms, without retrying. The response deadline remains 9,000 ms; 3,500 ms is the controlled abort-test timing, not a storage timeout setting.

The coordinator's **pre-fix live** wSOL measurement was token **2,086 ms**, all CoinGecko evidence ready **2,356 ms**, quotes ready **6,555 ms**, and insert done **8,808 ms**; the HTTP request timed out at **9,077 ms**. The insert alone took about **2,253 ms**. Queuing removes that insert from the response critical path: evidence and quotes still determine response time, and the row lands afterward. These are pre-fix observations, not a claim of post-fix live performance. The updated offline scheduling fixture uses token **2,100 ms**, pools **4,000 ms**, `/info` **3,500 ms**, three **2,000 ms** quotes, **2,100 ms** pacing, and an insert delayed **2,250 ms** after response close; its diagnostic records response and landing times separately. The coordinator must remeasure cold wSOL/Fartcoin; the live runner retains **<9,800 ms** for the HTTP response.

That offline fixture measured **8,351 ms to the queued response** and **10,617 ms to snapshot completion**, with zero insert requests before response close. The fixture deliberately models three slow quotes; its total exceeds a 10-second platform cap even though the response clears the application deadline. It proves scheduling and eventual insertion in the local lifecycle, not Vercel survival or live latency.

During a watch check, each mint's **history read and fresh inspection start together**. Comparison waits for both; the commit RPC remains synchronous and the response reports committed results. Its shape is list → claim the 60-second gate → `max(history, inspect)` → compare → commit. List/claim/storage latency and a cold provider path can still exhaust 9,000 ms; overlap does not guarantee a cold check will meet the deadline. Aborting the budget immediately frees the cold slot, even if old work has not settled, and its eventual cleanup cannot release a newer request's slot. A timed-out check may have committed one mint before another timed out; refresh history to see successful per-mint commits. Supabase transactions keep each mint's snapshot and alerts together.

H1 defenses require no paid service:

- Shared per-IP limit of **10 request units per minute**: inspect/add/list cost 1; check/cron cost 2 even if one or zero mints are watched. HTTP 429 includes Retry-After for this limit.
- **60-second per-mint in-memory cache**, max 64 entries. Full inspect may satisfy a watch check; a monitor-only result cannot replace the three-size inspect. One cold inspection/check per process rejects competing cold work with HTTP 429 instead of growing a quote backlog.
- **60-second shared check gate in Supabase**, common to manual checks, cron, and instances. Repeat checks return `cached: true` and do no provider work, snapshot insert, or alert insert. This is a cooldown response, not a new observation.
- A cold check is capped at **two mints**, at most **six CoinGecko reads plus two paced Jupiter quotes**. Monitoring tests only the $1,000 route needed by its deterministic rule; the full INSPECT path requests all three sizes. Market reads for the two mints run concurrently within one budget.

IP limits, the cold-work guard, Jupiter pacing, and the mint cache are **per serverless instance** and reset on restart; multiple instances can weaken their protection. The durable watch gate/cap and alert uniqueness remain shared. Vercel controls its forwarded-IP header; other deployments must use trusted forwarding. No distributed inspect limiter is claimed.

## Limitations

- **Per-instance admission limits.** The [fixed-window limiter](lib/limits.ts) allows 10 request units per IP per 60-second window, with a 2,000-IP map. Traffic can spend 10 units just before a window resets and another 10 just after; a full map rejects new IPs until entries expire. One cold inspection/check occupies the instance's slot; competing cold work immediately returns HTTP 429. The IP-limit 429 includes `Retry-After`; the cold-slot busy response has no retry header. Cache and pacing state also reset on restart.
- **Snapshots are queued without durable delivery.** [`after()`](lib/snapshot.ts) runs the insert after response close within the same platform invocation. `queued` confirms registration, and a cache hit reports `skipped`; neither confirms a new stored row. Platform termination can prevent the write, and no durable retry queue exists.
- **The watchlist has two shared slots.** [Watch storage](lib/watch-store.ts) has no user accounts, expiry, or removal API. A full list blocks other mints until an administrator frees a slot. Manual and daily checks share a 60-second gate; public callers can consume that gate. Monitoring checks only the $1,000 route. The 60-second mint cache can reuse an earlier observation. Alerts appear in the page, with no email, push delivery, or continuous polling.
- **Cold requests have limited time margin.** The [response budget](lib/budget.ts) is 9,000 ms against a 10-second function duration. Coordinator Phase 4 cold runs took about **5.5–6.1 seconds** (wSOL 5.52 s, BLESS 5.64 s, POPCAT 6.13 s); these are prior observations, not a latency guarantee. Queued inserts share the platform cap, and watch commits must finish inside the response budget.
- **Pool and authority evidence has bounded coverage.** The [provider query](lib/coingecko.ts) reads only the first page of up to 20 pools. Absence from that page does not prove pool closure. Pool reserves include both sides; the token-total reserve is a separate provider field, not an app-computed pool sum or executable depth. Holders and mint/freeze authorities come from provider `/info`; the app does not independently inspect Solana mint accounts or Token-2022 extensions.
- **Quotes have explicit failure categories.** [Jupiter](lib/jupiter.ts) records `no-route`, `timeout-or-unreachable`, `rate-limited`, `missing-sizing-data`, `invalid-sizing`, `invalid-response`, `service-rejected`, or `not-applicable`. HTTP 400/404 can mean no route or an invalid request; invalid JSON is classified as timeout/unreachable. An unavailable quote does not establish that selling is impossible. Quotes are time-sensitive, and the spot comparison can include fees, routing, timing, and stale prices.
- **History and alert bounds differ by storage mode.** The development fallback retains two observations per mint (64-mint history cap) and 50 alerts in volatile memory. Production reads the latest two observations and 50 alerts, but has no database alert-retention deletion policy. These are [read limits](lib/watch-store.ts), not a 50-row database cap. The [assessment rules](lib/analyzer.ts) are transparent, uncalibrated heuristics; market-cap categories never determine liquidity health.

## Deterministic assessment and alert rules

No pools or a null primary reserve → **INSUFFICIENT DATA**, even when volume is present. Otherwise attention is triggered by reserve **< $10,000**, provider-reported live mint/freeze authority, a positive honeypot flag, or **turnover >5× AND (primary reserve <$100,000 OR ≤2 returned pools)**. Exactly 5× does not trigger. System Program and the recognized incinerator authority are treated as unusable/revoked; missing authority remains unknown. OBSERVE means no configured attention threshold fired; it does not guarantee sellability. These heuristics are transparent and uncalibrated.

Quote health is a separate conclusion and does not change that status. Each missing size retains `failureKind` and its human-readable reason: no route (HTTP 400/404, provider route error, or no positive output), timeout/unreachable (including invalid JSON), rate limit, missing sizing data, invalid sizing, invalid response, service rejection, or same-mint route not applicable. The existing available → unavailable alert uses this kind: timeout/rate-limit alerts explain the transient failure and ask for a retry; no-route alerts say the route was not returned. Quote-health text is included in monitoring `assessmentEvidence`, and types travel in the existing evidence JSON. No schema migration is needed; historical untyped failures remain explicitly unclassified.

Each stored alert has mint, rule, headline, evidence bullets, interpretation, previous and current values, observation timestamps, and creation timestamp:

| Rule | Deterministic trigger |
| --- | --- |
| `RESERVE_DROP` | Same primary pool, positive known previous reserve, non-negative known current reserve, decrease **≥25%**. `(current − previous) / previous × 100`. Pool switches are labelled and excluded from this percentage. |
| `STATUS_ELEVATED` | **OBSERVE → ELEVATED ATTENTION**. Includes the current assessment's underlying evidence. |
| `PRIMARY_POOL_DISAPPEARED` | Previous primary address is absent from the current returned pool set. A different primary with the old pool still returned does not fire. |
| `QUOTE_UNAVAILABLE` | The $1,000 quote changes **available → unavailable**. Missing/not-checked quote fields do not establish route loss. Service failures are shown as possible causes; this is not proof selling is impossible. |

First observations establish a baseline; unchanged evidence emits no alert. Comparisons require the same mint and a strictly newer timestamp. Database uniqueness on mint/rule/previous/current timestamps makes replay idempotent. Snapshot commits use a mint lock and compare-and-commit check; a concurrent changed history is an explicit retry error. A cached inspect already stored before a watch check is compared to its previous snapshot without inserting the same point again; missing alerts for that pair are inserted idempotently. Alerts retain their original pair even after a later unchanged observation becomes latest.

Pool evidence is only the first page of up to 20 records, not a census. A pool absent from this query may have moved down the rankings. Comparing different pool reserves would be misleading, so it is not done. Reserve means **total of both sides**, not executable token-side liquidity.

## Data sources and quote math

CoinGecko Analyst/Pro defaults to `https://pro-api.coingecko.com/api/v3/onchain` with the server-side `x-cg-pro-api-key` header. Relative paths on `solana`:

- `/networks/solana/tokens/{mint}`: spot price, decimals, name/symbol, market cap, reserves/volume.
- `/networks/solana/tokens/{mint}/pools?page=1&include=dex`: reserves, volume, DEX names from included data, and base/quote relationships. The primary is the largest returned base-token pool, falling back explicitly to the largest overall pool.
- `/networks/solana/tokens/{mint}/info`: holders, top-10 share, authorities, GT Score, honeypot, and fallback decimals. Optional evidence fails soft; unknown stays unknown. GT Score is a labelled provider field, not an EXIT PROTOCOL score. Holder accounts may include pools, programs, and custodians.

For public GeckoTerminal development testing, `COINGECKO_BASE_URL=https://api.geckoterminal.com/api/v2 COINGECKO_API_KEY=dummy npm run dev` uses its corresponding paths and labels the stand-in. Live coordinator verification uses the actual Pro API.

Jupiter calls only `GET https://api.jup.ag/swap/v2/order` with `inputMint`, USDC `outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, and integer `amount`. Omitting `taker` is quote-only per the [Jupiter v2 docs](https://developers.jup.ag/docs/swap). There is no signing, wallet connection, or execution path.

Input units = floor(`sell USD / spot USD × 10^decimals`), computed with integer arithmetic and checked against Solana's u64 limit. Output = `outAmount / 10^6` USDC; implied execution price = output / actual rounded input tokens. **Difference vs CoinGecko spot** stores `(spot − execution price) / spot × 100` internally, displaying absolute above/below wording. An above-spot result is not a guaranteed premium; timing, routing, fees, market movement, and the 1 USDC = $1 assumption affect the comparison. Each unavailable size keeps its reason.

Data by CoinGecko. Assessments, comparisons, and alert rules are computed by EXIT PROTOCOL.

## How CoinGecko API is used

CoinGecko Onchain (GeckoTerminal) data is the core of every inspection — the
app has no other market-data source. One inspect starts three concurrent
CoinGecko reads (`/tokens/{mint}`, `/tokens/{mint}/pools`, `/tokens/{mint}/info`
on `solana`, via `pro-api.coingecko.com` with the server-side Analyst key):
spot price and decimals size the exit simulations; pool reserves and volumes
pick the primary pool and feed turnover; market cap assigns the test-category
tier; holders, top-10 share, mint/freeze authority, GT Score, and the
honeypot flag feed the deterministic assessment. Monitoring reuses the same
reads to compare stored observations. Labels, tiers, and alert rules are
EXIT PROTOCOL's own computation — GT Score is the only scored provider field
and is labelled as such. Attribution "Data by CoinGecko" appears in the UI
and in this README.

## How Solana is used

Solana is the chain being inspected. Every input is a Solana mint address;
every pool is a Solana DEX pool (Raydium, Orca, Meteora, PumpSwap, and others
returned by CoinGecko); exit capacity is tested with read-only Jupiter Swap
API v2 `/order` quotes into USDC (no taker, no signing, no execution, no
wallet connection). Input sizing uses the token's Solana decimals with integer
arithmetic checked against the u64 limit; mint/freeze authority evidence
comes from the provider's Solana token info. The app never sends a Solana
transaction — it inspects exit evidence before a human decides to enter.

## Hobby scheduling

**Yes — daily Vercel Cron is included in Hobby.** [`vercel.json`](vercel.json) configures `0 0 * * *` (UTC) at `/api/watch/cron`. The [official Cron usage/pricing docs](https://vercel.com/docs/cron-jobs/usage-and-pricing) limit Hobby cron expressions to once per day and per-hour accuracy: this can run anywhere from 00:00 to 00:59 UTC. The [management docs](https://vercel.com/docs/cron-jobs/manage-cron-jobs) confirm GET invocation, the same function-duration limit, and no automatic retry. More frequent monitoring remains the visible **Check now** button; this daily cadence is not continuous protection.

Cron becomes active only after a production deployment, if enabled in the project. No deployment or cron execution is claimed in this change. No new secret is required: the GET adapter is public, like the manual POST, and uses identical limits plus the durable cooldown. Its headers are not treated as authentication. A public request can consume the cooldown and make the scheduled invocation a no-op. Observe last check time and refresh/run manually after an error. No email or push notification is sent.

## Verification and coordinator-only runners

```bash
npm run typecheck
npm run build
npm test
```

Tests use placeholders, fake fetch responses, and injected controlled observations. They cover H1/H2, typed errors, input handling, text bounds, M3/M4/L1, alert transitions/boundaries, pool comparability, unchanged controls, duplicate snapshots, partial failures, and the atomic RPC contract. Phase 3 fix tests additionally exercise token-first overlap, `/info` decimals fallback, real quote pacing and timeouts, slow/aborted fetches through the installed Supabase client, immediate slot release and ownership after timeout, and the clear PGRST205 schema-not-ready 503. Fix round 2 uses the installed Next `after()` request lifecycle to prove no insert before response close, the queued HTTP contract, eventual row readability through the mocked Supabase client, an independent background signal, safe failure logging, cache-hit skipping, and history/inspection overlap with synchronous commit. They do not claim a live schema test.

Follow-up coverage checks just below, at, and just above every market-cap boundary, explicit unknowns, report/cache/queued-snapshot round trips, and market-cap independence from assessment and alerts. Offline React rendering covers the seven-category strip, hidden tab panels retaining all provider/pool evidence, all three exit sizes, numbered assessment observations, snapshot status, and the five-step page. These checks do not establish browser layout at 390px or deployed timing; those remain coordinator checks.

Phase 5 coverage adds fixed-window expiry and map capacity, an eleven-request offline HTTP limit check, complete cache replay and 60-second expiry, monitor-only cache isolation, cancellation during quote pacing, actual local-store caps, provider-reserve wording, and distinct status/quote-health/evidence/limitations/action blocks across all three verdicts.

Offline tests for the live runner's bounded snapshot polling and read-only helper (no real HTTP):

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p '*_test.py' -v
```

After applying the SQL, export fresh credentials into the process environment using the coordinator's own authorized mechanism. These runners never look up credentials or import connector helpers. Start from this directory; do not paste keys in command arguments or files:

```bash
python3 tests/live-phase3.py
# Optional later: a second fresh market observation rather than an immediate cached check.
python3 tests/live-phase3.py --fresh-second
```

The runner starts/terminates only its own loopback production server (port 3103), performs timed cold wSOL/Fartcoin inspects (expected OBSERVE; actual evidence may change), asserts `snapshotStorage.status == "queued"`, then polls `token_snapshots` by exact mint and `inspected_at` through `tests/supabase_read.py`. The poll allows **10 seconds**, bounds each read by the remaining wait (at most 3 seconds), and fails clearly if the row never appears. HTTP wall time and subsequent snapshot landing time are recorded separately. It adds both mints to the shared watchlist, checks twice, and records `logs/live-phase3-results.json`. The HTTP wall-time target is **<9,800 ms**, with a **9,000 ms application deadline** against a 10,000 ms platform budget. Cached repeats must not add alerts. A fresh second observation must not create an alert when the monitored evidence is unchanged. The two slots must be empty or already assigned to wSOL/Fartcoin. Existing watch state and alert rows are preserved.

Controlled **two-snapshot deterioration** proof using the actual local fallback store and check implementation (no real market requests; allow about 125 seconds for real cooldowns):

```bash
env -u SUPABASE_URL -u SUPABASE_SERVICE_ROLE_KEY NODE_ENV=test node --conditions=react-server --import tsx tests/deterioration-proof.ts
```

The clearly labelled fixture is **$12,000 / OBSERVE / quote available → $8,000 / ELEVATED ATTENTION / quote unavailable** in the same pool: **−33.3333%**, producing three alert rows with reasons and the pair side by side. A third unchanged observation must produce zero new alerts. Receipt: `logs/phase3-deterioration-proof.json`. To exercise real Supabase transactions with synthetic evidence, use the same node command with `--supabase` and process-env credentials, in an isolated database/watchlist with a free slot and no existing fixture history. This is explicitly controlled evidence, never a live token claim. The standard local proof does not require schema or credentials.

See [`logs/sol-phase3-verdict.md`](logs/sol-phase3-verdict.md) for the coordinator's original findings, [`logs/sol-phase3-fix-verdict.md`](logs/sol-phase3-fix-verdict.md) for round 1, and [`logs/sol-phase3-fix2-verdict.md`](logs/sol-phase3-fix2-verdict.md) for the eventual-storage fix and current verification limits.
