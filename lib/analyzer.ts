import type { Assessment, ExitQuote, InspectionData } from "@/lib/types";
import { quoteFailureLabel, spotDifference } from "@/lib/presentation";
export type { Assessment } from "@/lib/types";

// Phase 1 wSOL evidence: $14.32M primary reserve, 20 returned pools, 5.59x
// turnover incorrectly returned ELEVATED ATTENTION. Keep >5x as an activity trigger,
// but require thin reserves or very few returned pools. $100K means our $10K
// largest exit is already 10% of both-side reserves; <=2 pools is only a
// limited-route-diversity proxy, not a claim about every pool on Solana.
const THIN_RESERVE_USD = 100_000;
const FEW_POOLS = 2;

/**
 * Deterministic first-pass assessment.
 * These are transparent heuristics, not a validated risk model or investment advice.
 * Pool "liquidity" below is always the pool's TOTAL reserve (both sides),
 * never token-side executable depth. Jupiter quotes are separate evidence.
 */
export function buildAssessment(data: InspectionData, exitQuotes: ExitQuote[] = []): Assessment {
  const observations: string[] = [];
  const limitations: string[] = [];
  const liquidity = data.metrics.primaryLiquidityUsd;
  const ratio = data.metrics.volumeToLiquidity;
  const highTurnoverNeedsAttention = ratio !== null && ratio > 5
    && ((liquidity !== null && liquidity < THIN_RESERVE_USD) || data.metrics.poolCount <= FEW_POOLS);
  const info = data.tokenInfo;
  limitations.push(...info.limitations);
  if (info.holderCount !== null) observations.push(`${info.source}: ${info.holderCount.toLocaleString("en-US")} holders${info.holdersUpdatedAt ? ` (provider update ${info.holdersUpdatedAt})` : ""}.`);
  if (info.top10HolderSharePct !== null) {
    observations.push(`${info.source}: top-10 holders account for ${info.top10HolderSharePct.toFixed(4)}% of supply. This concentration figure does not identify beneficial owners or distinguish exchange, pool, and program accounts.`);
  }
  for (const [label, authority] of [["Mint", info.mintAuthority], ["Freeze", info.freezeAuthority]] as const) {
    if (authority.state === "live") observations.push(`${info.source}: ${label.toLowerCase()} authority is still live${authority.address ? ` (${authority.address})` : ""}; ${label === "Mint" ? "additional tokens may be minted" : "token accounts may be frozen"}.`);
    if (authority.state === "revoked") observations.push(`${info.source}: ${label.toLowerCase()} authority is reported revoked or assigned to a recognized unusable address.`);
  }
  if (info.gtScore !== null) observations.push(`${info.source}: GT Score is ${info.gtScore.toFixed(2)} / 100, a provider field; it is not an EXIT PROTOCOL risk score or a safety guarantee.`);
  if (info.honeypot !== null) observations.push(`${info.source}: honeypot flag is ${info.honeypot ? "TRUE; investigate sell restrictions" : "FALSE; this alone does not establish sellability"}.`);
  if (data.token.decimals === null) limitations.push("Token decimals are N/A in both token and /info data; base-unit exit amounts cannot be calculated.");

  if (data.metrics.poolCount === 0) {
    observations.push("No pools were returned for this token by the current CoinGecko query.");
    limitations.push("Without pool evidence, liquidity health cannot be assessed.");
    return assessmentDetails(data, "INSUFFICIENT DATA", observations, limitations, exitQuotes);
  }

  if (data.metrics.baseTokenPoolCount > 0) {
    observations.push(`${data.metrics.poolCount} pool record(s) were returned, ${data.metrics.baseTokenPoolCount} with this token as the base token. The largest base-token pool is used as the primary reference, not as a guarantee of executable liquidity.`);
  } else {
    observations.push(`${data.metrics.poolCount} pool record(s) were returned, but none list this token as the base token. The largest pool overall is used as a fallback reference only.`);
    limitations.push("No base-token pool was found, so the primary pool is a quote-side pool. Its reserve says little about selling this token.");
  }

  if (liquidity === null) {
    observations.push("Primary pool reserve value is unavailable.");
    limitations.push("Liquidity value is missing. No liquidity-based classification was made.");
  } else if (liquidity < 10_000) {
    observations.push("The primary pool reports less than $10,000 in total reserve value. Small exits may still have material execution impact.");
  } else if (liquidity < 100_000) {
    observations.push("The primary pool reports under $100,000 in total reserve value. Validate the exact route and trade size before relying on this liquidity.");
  } else {
    observations.push("The primary pool reports at least $100,000 in total reserve value. This does not establish that the full amount is available to a specific swap route.");
  }
  observations.push("Pool reserve is the total of both sides of the pool, not the amount available to sell this token. Treat it as an upper-bound context figure, not executable depth.");

  if (data.token.totalReserveUsd !== null) {
    observations.push(`CoinGecko reports a token-total reserve field of $${data.token.totalReserveUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}. It is reported separately from individual pool reserves; this inspection does not compute it by summing the returned pools. It cannot establish executable depth.`);
  }

  if (ratio === null) {
    limitations.push("24-hour volume-to-liquidity ratio could not be calculated because volume or reserve data is missing.");
  } else {
    observations.push(`Primary-pool 24h volume is ${(ratio * 100).toFixed(1)}% of reported total reserve value (${ratio.toFixed(2)}x turnover). This is descriptive activity, not proof of depth.`);
    if (highTurnoverNeedsAttention) {
      const reasons = [liquidity !== null && liquidity < THIN_RESERVE_USD ? "primary total reserve is below $100,000" : null,
        data.metrics.poolCount <= FEW_POOLS ? "at most 2 pools were returned" : null].filter(Boolean).join(" and ");
      observations.push(`High turnover warrants attention because ${reasons}. The >5x rule requires thin reserves or few pools: a $10,000 exit is 10% of a $100,000 both-sides reserve, and <=2 returned pools suggests limited route diversity. Investigate trade-level evidence; turnover alone does not prove wash trading.`);
    } else if (ratio > 5) {
      observations.push(`High turnover alone does not elevate this report: primary total reserve is at least $100,000 and more than 2 pools were returned. Deep, multi-pool quote assets such as wSOL can normally turn over >5x daily; the thin-reserve/few-pools trigger is not met (${data.metrics.poolCount} returned pools, $${liquidity?.toLocaleString("en-US", { maximumFractionDigits: 2 })} primary reserve).`);
    }
  }

  if (data.pools.length > 1) {
    const known = data.pools.filter(p => p.liquidityUsd !== null);
    const total = known.reduce((sum, p) => sum + (p.liquidityUsd ?? 0), 0);
    const share = total > 0 && known[0]?.liquidityUsd !== null ? (known[0].liquidityUsd as number) / total : null;
    if (share !== null) observations.push(`The largest pool represents ${(share * 100).toFixed(1)}% of the sum of reported pool reserves. Pool reserves are shown separately and must not be treated as one executable pool.`);
  }

  for (const quote of exitQuotes) {
    if (quote.status === "unavailable") limitations.push(`Jupiter $${quote.sellUsd.toLocaleString("en-US")} exit quote unavailable: ${quote.reason}`);
  }
  limitations.push("Only the first page of up to 20 pool records is inspected; returned pool counts are not a census of all Solana pools.");
  limitations.push("Jupiter quotes are indicative, time-sensitive USDC outputs, not executed trades. The comparison assumes 1 USDC = $1; its difference from CoinGecko spot can include fees, timing, routing, or stale prices as well as trade-size impact.");
  limitations.push("This inspection describes one point in time. The watchlist compares stored snapshots for changes.");
  limitations.push("CoinGecko pool reserve and volume fields are provider-reported market data, not guaranteed executable depth.");

  const status = liquidity === null
    ? "INSUFFICIENT DATA"
    : (liquidity !== null && liquidity < 10_000) || highTurnoverNeedsAttention
      || info.mintAuthority.state === "live" || info.freezeAuthority.state === "live" || info.honeypot === true
      ? "ELEVATED ATTENTION"
      : "OBSERVE";

  return assessmentDetails(data, status, observations, limitations, exitQuotes);
}

function quoteHealth(quotes: ExitQuote[]): Assessment["quoteHealth"] {
  const available = quotes.filter(quote => quote.status === "available").length;
  const allThree = quotes.length === 3 && [100, 1_000, 10_000].every(size => quotes.some(quote => quote.sellUsd === size));
  const headline = !quotes.length ? "No exit sizes checked"
    : !available ? "No exit sizes quoted"
      : available === quotes.length ? allThree ? "All three exit sizes quoted"
        : quotes.length === 1 ? `The $${quotes[0].sellUsd.toLocaleString("en-US")} exit size quoted` : `All ${quotes.length} exit sizes quoted`
        : `${available} of ${quotes.length} exit sizes quoted`;
  return { headline, details: quotes.map(quote => quote.status === "available"
    ? `$${quote.sellUsd.toLocaleString("en-US")} exit: live quote, ${quote.outputUsdc?.toLocaleString("en-US", { maximumFractionDigits: 6 })} USDC. Difference vs CoinGecko spot: ${spotDifference(quote.priceImpactVsSpotPct)}.`
    : `$${quote.sellUsd.toLocaleString("en-US")} exit: unavailable. ${quoteFailureLabel(quote.failureKind)}: ${quote.reason ?? "no usable quote returned"}`) };
}

function assessmentDetails(data: InspectionData, status: Assessment["status"], observations: string[], limitations: string[], exitQuotes: ExitQuote[]): Assessment {
  const reserve = data.metrics.primaryLiquidityUsd;
  const evidenceDetected: string[] = [];
  if (data.metrics.poolCount === 0) evidenceDetected.push("CoinGecko returned no pool records.");
  if (reserve === null) evidenceDetected.push("Primary pool reserve is unavailable; volume alone cannot support an OBSERVE verdict.");
  if (reserve !== null && reserve < 10_000) evidenceDetected.push(`Primary pool total reserve is $${reserve.toLocaleString("en-US", { maximumFractionDigits: 2 })}, below the $10,000 attention threshold (both sides).`);
  if (data.metrics.volumeToLiquidity !== null && data.metrics.volumeToLiquidity > 5
    && ((reserve !== null && reserve < THIN_RESERVE_USD) || data.metrics.poolCount <= FEW_POOLS)) {
    evidenceDetected.push(`Turnover is ${data.metrics.volumeToLiquidity.toFixed(2)}×, with ${reserve !== null && reserve < THIN_RESERVE_USD ? "reserve below $100,000" : "at most two returned pools"}.`);
  }
  for (const [label, value] of [["Mint", data.tokenInfo.mintAuthority], ["Freeze", data.tokenInfo.freezeAuthority]] as const) {
    if (value.state === "live") evidenceDetected.push(`${label} authority is reported live by CoinGecko /info.`);
  }
  if (data.tokenInfo.honeypot === true) evidenceDetected.push("CoinGecko /info reports a positive honeypot flag.");
  if (!evidenceDetected.length) evidenceDetected.push("No configured attention threshold fired in the available reserve, turnover, and authority evidence.");
  return {
    status, observations, limitations, evidenceDetected, quoteHealth: quoteHealth(exitQuotes),
    headline: status === "INSUFFICIENT DATA" ? "Reserve evidence incomplete"
      : reserve !== null && reserve < 10_000 ? `Primary pool reserve $${reserve.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
        : status === "ELEVATED ATTENTION" ? "Exit conditions require attention" : "No attention threshold detected",
    interpretation: status === "INSUFFICIENT DATA" ? "The available evidence cannot establish current exit conditions. Retry when pool reserve data is available."
      : status === "ELEVATED ATTENTION" ? "These specific conditions warrant closer inspection of liquidity and the quoted route before relying on an exit. This is a transparent heuristic, not a prediction."
        : "The available evidence does not trigger the configured attention rules. OBSERVE does not guarantee sellability; monitor for changes between inspections."
  };
}
