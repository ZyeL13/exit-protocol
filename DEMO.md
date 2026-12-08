# Demo route: BLESS → POPCAT → controlled deterioration

Use **LOAD BLESS**, then **INSPECT TOKEN**; repeat with **LOAD POPCAT**. Presets fill only the mint input. Show each report's observation timestamp and cache label, primary pool's pinned row, $1,000 USDC output, and prominent quote-health conclusion beside the assessment. Market cap groups the examples; pool reserves and quotes establish the contrast. Data by CoinGecko; quotes by Jupiter.

**Fresh live observations — PENDING COORDINATOR RE-VERIFICATION AFTER PUSH.** Before recording, the coordinator replaces every placeholder below using fresh BLESS/POPCAT inspections and records `inspectedAt` in UTC. Wait for the 60-second cache to expire if needed. If a quote is unavailable, record its typed reason rather than reusing an old output.

| Token / full mint | Fresh observation UTC | Market cap | Primary reserve (both sides) | $1,000 → USDC | Status / quote health |
| --- | --- | --- | --- | --- | --- |
| BLESS `A1t2UviBYwyfYZDJyKY2W6Td8ritgsCriUDuNaAQN49S` | **[PENDING]** | **[PENDING]** | **[PENDING]** | **[PENDING]** | **[PENDING]** |
| POPCAT `7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr` | **[PENDING]** | **[PENDING]** | **[PENDING]** | **[PENDING]** | **[PENDING]** |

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
