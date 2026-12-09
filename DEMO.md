# Demo route: BLESS → POPCAT → controlled deterioration

Use **LOAD BLESS**, then **INSPECT TOKEN**; repeat with **LOAD POPCAT**. Presets fill only the mint input. Show each report's observation timestamp and cache label, primary pool's pinned row, $1,000 USDC output, and prominent quote-health conclusion beside the assessment. Market cap groups the examples; pool reserves and quotes establish the contrast. Data by CoinGecko; quotes by Jupiter. Follow the [three-minute shot list](DEMO-VIDEO-SHOTLIST.md) for clicks and narration.

## Recorded live contrast — TAKE 5 (recorded 2026-12-09 08:33–08:35 UTC / 15:33–15:35 WIB)

**Take-5 figures (video `docs/demo-video.mp4`, 152 s, 2:32).** Recorded before
the voiceover was written, so the narration matches these frames exactly
(strict-review fix #2). BLESS was pre-warmed (inspect + interpret before the
recording browser launched) with an inference check — the cached synthesis had
to contain a Phase 6.2 comparison sentence; POPCAT was **not** pre-warmed —
its report and AGENT INTERPRETATION synthesis are live on camera
(`PANELS: BLESS=ai POPCAT=ai`). BLESS panel inference verified on screen
("A 10,000 exit size is larger than the 4,622.02 primary reserve."); POPCAT's
panel is a plain paraphrase with NO inference — the recorder log's
"POPCAT inference=true" was a false positive from the panel label word
"above" ("evidence above"); the checker now strips the fixed labels. A
legibility zoom was injected for the recording (quote outputs 30px, headline
34px, interpretation 17px — raised from 15px after the take-4 review);
screenshots 03/04 were retaken with the zoom on. Beat-8 caption shows raw
API `priceImpactVsSpotPct` values (positive = below spot, negative = above
spot) without direction words — the narration and the on-screen cards state
the directions in words. The receipt runs on a SECOND page (created during
beat 9, rendered + settled before its clip starts) and the two raw videos are
concatenated (app 0–132s + receipt 20s); the video ends on the receipt with a
fade-out at 151–152s — no return to the app, no hero jump (take-4's ending
defect, fixed).

| Token / full mint | Fresh observation UTC | Market cap | Primary reserve (both sides) | $1,000 → USDC | Status / quote health |
| --- | --- | --- | --- | --- | --- |
| BLESS `A1t2UviBYwyfYZDJyKY2W6Td8ritgsCriUDuNaAQN49S` | 2026-12-09T08:33:37.572Z (CACHED OBSERVATION) | $10M–$50M tier (exact figure not visible in the recorded frames) | $4,622.02 (Meteora) | 847.33 USDC | ELEVATED ATTENTION / "All three exit sizes quoted" |
| POPCAT `7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr` | 2026-12-09T08:35:00.849Z (NEW OBSERVATION) | $24,447,141.24 | $2,013,336.24 (Raydium) | 998.96 USDC | OBSERVE / "All three exit sizes quoted" |

Contrast beat for the recording: BLESS $10,000 → 2,699.74 USDC (73.00% below
spot) vs POPCAT $10,000 → 9,975.17 USDC (0.25% below spot). BLESS $100 →
95.19 USDC (4.81% below spot); POPCAT $100 → 99.91 USDC (0.09% below spot).
BLESS $1,000 → 847.33 USDC (15.27% below spot); POPCAT $1,000 → 998.96 USDC
(0.10% below spot). This run's quotes are all below spot — a below-spot quote
reflects fees, routing, timing, or stale prices, not a guaranteed discount.
Both recorded market caps fall in **$10M–$50M**.

Previous recorded run (take 4, 2026-12-09 ~07:20 UTC): BLESS $1,000 →
895.31 USDC, POPCAT $1,000 → 1,002.11 USDC; BLESS $10,000 → 2,674.51 USDC
(−73.25%), POPCAT $10,000 → 10,012.58 USDC (+0.13%). Superseded by take 5.

## Historical planning reference

Historical planning reference only — **matrix 2026-12-08 ~12:00 UTC**. These figures are stale and are not recording targets or current app results:

| Token | Matrix market cap | Matrix primary reserve | Matrix $1,000 → USDC |
| --- | --- | --- | --- |
| BLESS | $31.81M | $4,622 | 856.92 USDC |
| POPCAT | $24.00M | $1.998M | 998.54 USDC |

Compare **Difference vs CoinGecko spot** with its above/below label. This comparison can include fees, timing, routing, or stale prices. Total pool reserve is not executable depth. LIANG/FLOKIMAS use FDV fallback in the research matrix and are not app presets or market-cap examples.

## CONTROLLED EVIDENCE — NOT LIVE MARKET DATA

Finish with the existing [controlled deterioration receipt](logs/phase3-deterioration-proof.json), corroborated by the monitor pipeline test in [tests/phase3.test.ts](tests/phase3.test.ts). Show this explicit previous/current pair; the receipt is a recorded fixture run, not a selectable live-token result:

| Controlled observation | UTC in the recorded fixture | Same primary reserve (both sides) | Assessment | $1,000 quote |
| --- | --- | --- | --- | --- |
| Previous baseline | 2026-12-08T12:07:45.643Z | $12,000 | OBSERVE | Available |
| Current deterioration | 2026-12-08T12:08:46.650Z | $8,000 | ELEVATED ATTENTION | Unavailable (controlled route loss) |

**−33.333% same-pool reserve change; exactly 3 alerts:** `RESERVE_DROP`, `STATUS_ELEVATED`, `QUOTE_UNAVAILABLE`. The receipt retains each alert's reasons, timestamps, and previous/current pair. Its third unchanged observation creates **0 new alerts**. Present this as controlled evidence of the comparison rules after the timestamped BLESS/POPCAT observations. Display the **CONTROLLED EVIDENCE — NOT LIVE MARKET DATA** label throughout this beat; open the existing receipt in a separate viewer. The production interface has no fixture selector, and its live watchlist or alert history may show different evidence.
