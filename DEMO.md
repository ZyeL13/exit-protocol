# Demo route: BLESS → POPCAT → controlled deterioration

Use **LOAD BLESS**, then **INSPECT TOKEN**; repeat with **LOAD POPCAT**. Presets fill only the mint input. Show each report's observation timestamp and cache label, primary pool's pinned row, $1,000 USDC output, and prominent quote-health conclusion beside the assessment. Market cap groups the examples; pool reserves and quotes establish the contrast. Data by CoinGecko; quotes by Jupiter. Follow the [three-minute shot list](DEMO-VIDEO-SHOTLIST.md) for clicks and narration.

## Recorded live contrast — re-verify before recording

**Yè-verified live observations, 2026-12-09 ~04:18 UTC (9 Dec 11:18 WIB). Re-verify before recording.** Timestamps below are the app's `inspectedAt` values from that run. Preserve these recorded figures; capture any changed numbers with a new timestamp before recording. (Previous recorded run: 2026-12-08 ~17:47 UTC — BLESS $1,000 → 837.03 USDC, POPCAT $1,000 → 996.18 USDC; superseded by the run below. Run before that: 2026-12-08 ~15:05 UTC — BLESS $1,000 → 822.92 USDC, POPCAT $1,000 → 1,002.98 USDC.)

| Token / full mint | Fresh observation UTC | Market cap | Primary reserve (both sides) | $1,000 → USDC | Status / quote health |
| --- | --- | --- | --- | --- | --- |
| BLESS `A1t2UviBYwyfYZDJyKY2W6Td8ritgsCriUDuNaAQN49S` | 2026-12-09T04:17:54.390Z | $27,572,438.90 | $4,622.02 | 858.96 USDC | ELEVATED ATTENTION / "All three exit sizes quoted" |
| POPCAT `7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr` | 2026-12-09T04:18:00.695Z | $24,622,377.65 | $2,006,470.78 | 999.23 USDC | OBSERVE / "All three exit sizes quoted" |

Contrast beat for the recording: BLESS $10,000 → 2,578.38 USDC (−74.22% vs CoinGecko spot) vs POPCAT $10,000 → 9,977.93 USDC (−0.22% vs spot). BLESS $100 → 97.50 USDC (−2.50%); POPCAT $100 → 99.94 USDC (−0.06%).

Both recorded market caps fall in **$10M–$50M**. For the $1,000 exit, the recorded differences are **14.10% below spot** for BLESS and **0.08% below spot** for POPCAT. Quote availability and the structural status answer separate questions: BLESS was ELEVATED ATTENTION with all three quotes available. Prior coordinator cold inspections took about **5.5–6.1 seconds** (Phase 4: BLESS 5.64 s; POPCAT 6.13 s. Phase 5: three sequential cold inspects in 18.4 s total, ~6.1 s each), not a current latency promise. Keep the loading state in the dry-run timing.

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
