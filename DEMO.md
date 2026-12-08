# Demo route: BLESS → POPCAT → controlled deterioration

Use **LOAD BLESS**, then **INSPECT TOKEN**; repeat with **LOAD POPCAT**. Presets fill only the mint input. Show each report's observation timestamp and cache label, primary pool's pinned row, $1,000 USDC output, and prominent quote-health conclusion beside the assessment. Market cap groups the examples; pool reserves and quotes establish the contrast. Data by CoinGecko; quotes by Jupiter.

**Fresh live observations — verified by the coordinator after the Phase 4 push, 2026-12-08 ~15:05 UTC (22:05 WIB).** BLESS and POPCAT inspected live against the deployed app; timestamps are the apps' `inspectedAt` values.

| Token / full mint | Fresh observation UTC | Market cap | Primary reserve (both sides) | $1,000 → USDC | Status / quote health |
| --- | --- | --- | --- | --- | --- |
| BLESS `A1t2UviBYwyfYZDJyKY2W6Td8ritgsCriUDuNaAQN49S` | 2026-12-08T15:05:02.482Z | $32,203,538.88 | $4,622.02 | 822.92 USDC | ELEVATED ATTENTION / "All three exit sizes quoted" |
| POPCAT `7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr` | 2026-12-08T15:05:08.748Z | $23,325,007.60 | $1,948,774.32 | 1,002.98 USDC | OBSERVE / "All three exit sizes quoted" |

Contrast beat for the recording: BLESS $10,000 → 2,942.79 USDC (−70.57% vs CoinGecko spot) vs POPCAT $10,000 → 10,015.25 USDC (+0.15% vs spot). BLESS $100 → 89.15 USDC (−10.85%); POPCAT $100 → 100.33 USDC (+0.33%).

Historical planning reference only — **matrix 2026-12-08 ~12:00 UTC, re-verify before recording**. These figures are stale and are not current app results:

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

**−33.333% same-pool reserve change; exactly 3 alerts:** `RESERVE_DROP`, `STATUS_ELEVATED`, `QUOTE_UNAVAILABLE`. The receipt retains each alert's reasons, timestamps, and previous/current pair. Its third unchanged observation creates **0 new alerts**. Present this as controlled evidence of the comparison rules, separate from the fresh BLESS/POPCAT observations.
