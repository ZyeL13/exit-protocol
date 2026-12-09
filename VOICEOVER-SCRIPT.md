# EXIT PROTOCOL — demo video voiceover script, TAKE 5

**Voice:** yè's speaking voice (default), English, one MP3 per beat.
**Source figures:** read from the recorded take-5 frames (joined video
`take5-joined.mp4`, recorded 2026-12-09 08:33–08:35 UTC / 15:33–15:35 WIB).
BLESS inspectedAt 2026-12-09T08:33:37.572Z (CACHED OBSERVATION); POPCAT
inspectedAt 2026-12-09T08:35:00.849Z (NEW OBSERVATION). Spoken numbers are
rounded; exact figures stay on screen.
**Record-first:** the screen was recorded before this script was written, so
the narration matches the recorded frames exactly (strict-review fix #2).
**Prosody:** token/status names in normal case ("Bless", "Elevated Attention",
"Observe") — take 3's all-caps "BLESS is ELEVATED ATTENTION" made the TTS
pause after "Bless.". The beat-8 caption's parenthetical percentages are raw
API values (positive = below spot, negative = above spot) and read ambiguously
without direction words — the narration states the directions in words, and
the on-screen cards state them too.
**Reuse:** beats 01, 02, 03, 06, 09 reuse the take-4 MP3s (identical text,
verified fit). Beats 04, 05, 07, 08, 10 are newly generated for take 5
(figures drifted between takes: BLESS $100 flipped from above spot to 4.81%
below; POPCAT $1,000 flipped from above spot to 0.10% below).
**Fixture beat:** one 20s beat (02:12–02:32) — the pair + the three alerts +
the closing line. Receipt times and the third-observation control stay on
screen, not narrated (they do not fit ~19s of speech at ~2.1 words/sec).

| Beat | Time | Spoken text |
| --- | --- | --- |
| 01 | 00:00–00:03 | Know your exit before you enter. |
| 02 | 00:03–00:15 | Exit Protocol gathers the evidence and tests three exit sizes. Start with Bless. The preset supplies its mint, and CoinGecko supplies the market evidence. |
| 03 | 00:15–00:34 | This recorded observation groups Bless in the ten-to-fifty-million-dollar tier, with a four thousand six hundred twenty-two dollar primary pool reserve. Market cap groups the example. Twenty pools returned, all with Bless as the base token. The pinned row is the largest. |
| 04 | 00:34–00:54 | The recorded one-thousand-dollar exit quotes eight hundred forty-seven USDC, fifteen point three percent below CoinGecko spot. The one-hundred-dollar quote is ninety-five USDC, four point eight percent below. Jupiter quotes only; nothing is executed. |
| 05 | 00:54–01:12 | Bless is Elevated Attention. The reserve is four thousand six hundred twenty-two dollars, below the ten-thousand-dollar threshold. The agent compares: a ten-thousand-dollar exit is larger than the reserve. It does not change the status; it explains it. |
| 06 | 01:12–01:24 | Now Popcat, in the same market-cap group. The preset supplies its mint, and the evidence loads fresh. Same tier, different story. |
| 07 | 01:24–01:42 | This recorded observation has a twenty-four point four million dollar market cap, a two million dollar primary reserve, and nine hundred ninety-nine USDC for one thousand dollars, a tenth of a percent below spot. It is Observe. |
| 08 | 01:42–02:00 | At ten thousand dollars, Bless quotes two thousand seven hundred USDC, seventy-three percent below spot. Popcat quotes nine thousand nine hundred seventy-five USDC, a quarter of a percent below spot. Neither output is guaranteed execution. |
| 09 | 02:00–02:12 | The monitor compares stored observations and checks the one-thousand-dollar route. Both are Observe, no alert recorded. A baseline alone creates no alert. |
| 10 | 02:12–02:32 | Controlled fixture, not live market data. Same pool, twelve thousand dollars Observe to eight thousand Elevated, a drop of thirty-three point three percent. Exactly three alerts, each with its reason. Inspect the evidence, check the exit, watch for change. |

## Exact on-screen figures behind the spoken words

| Token | inspectedAt (UTC) | Market cap | Primary reserve | $100 → USDC | $1,000 → USDC | $10,000 → USDC | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| BLESS | 2026-12-09T08:33:37.572Z | $10M–$50M tier (exact figure not visible in the recorded frames; not stated in narration) | $4,622.02 (Meteora) | 95.1851 (−4.8149%) | 847.3264 (−15.2674%) | 2,699.7411 (−73.0026%) | ELEVATED ATTENTION |
| POPCAT | 2026-12-09T08:35:00.849Z | $24,447,141.24 | $2,013,336.24 (Raydium) | 99.9094 (−0.0906%) | 998.9565 (−0.1044%) | 9,975.1655 (−0.2483%) | OBSERVE |

BLESS: spot $0.0162207, 24h primary volume $0, turnover 0.00×, 20 pools · 20
base-token, holders 5,674, top-10 92.3090%, GT Score 39.74, token-total reserve
$5,695.84. POPCAT: spot $0.0249466, 24h primary volume $187,896.01, 20 pools ·
19 base-token. Both: quoteHealth "All three exit sizes quoted". Both market
caps in $10M–$50M. Controlled fixture figures unchanged (see DEMO.md).
Monitor at recording: SOL +0.2% vs previous, FARTCOIN −0.8%, both OBSERVE,
no alerts; last check 7:14 AM WIB.

## AGENT INTERPRETATION panels as recorded

BLESS (frame f-058, inference PRESENT — direction form, verified on screen):
"Indicative exits of 100, 1,000, and 10,000 show USDC outputs of 95.19,
847.33, and 2,699.74, with differences of 4.81%, 15.27%, and 73%. A 10,000
exit size is larger than the 4,622.02 primary reserve. Watch the both-sides
primary reserve against the 10,000 attention threshold and the quoted
differences at those exit sizes, treating the reserve as both-sides context
rather than executable depth and indicative quotes as not guaranteeing
execution."

POPCAT (frame app-t101, inference ABSENT — plain paraphrase): "The indicative
exit conditions mean that quoted conversions for 100, 1,000, and 10,000 sizes
produce 99.91, 998.96, and 9,975.17 USDC, with difference percentages of
0.09%, 0.1%, and 0.25%. Those quotes are indicative and do not guarantee
execution, while the 2,013,336.24 reserve is both-sides context rather than
executable depth. No configured attention threshold fired in the available
reserve, turnover, and authority evidence, so those thresholds are the next
supplied evidence to watch." The recorder log's "POPCAT inference=true" was a
FALSE POSITIVE: the panel label "AI-generated synthesis of the deterministic
evidence above" contains the word "above", which the direction-phrase check
matched. The checker (`hasInferenceText` in record.mjs) now strips both fixed
labels before checking. The VO claims no inference for POPCAT; BLESS carries
the inference money shot, as planned.
