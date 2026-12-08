import type { AlertRule, InspectionEvidence, SnapshotComparison, SnapshotPoint, WatchAlert } from "@/lib/types";
import { tokenText } from "@/lib/input";
import { quoteFailureLabel } from "@/lib/presentation";

export const WATCH_LIMIT = 2;
export const WATCH_NOTICE = "Shared watchlist · up to 2 mints · checks compare stored observations, not price predictions. Daily checks are configured for production; Check now runs a visible manual check.";

export function snapshotPoint(report: InspectionEvidence): SnapshotPoint {
  const primary = report.pools.find(pool => pool.isBaseTokenPool) ?? report.pools[0];
  const quote = report.exitQuotes.find(value => value.sellUsd === 1_000);
  return {
    mint: report.token.address, name: tokenText(report.token.name), symbol: tokenText(report.token.symbol),
    inspectedAt: report.inspectedAt, primaryPool: primary?.address || null,
    poolAddresses: report.pools.map(pool => pool.address).filter(Boolean),
    primaryReserveUsd: report.metrics.primaryLiquidityUsd, status: report.assessment.status,
    quote1000: quote?.status ?? "not checked", quoteReason: quote?.reason ?? null, quoteFailureKind: quote?.failureKind ?? null,
    assessmentEvidence: [...(report.assessment.evidenceDetected ?? report.assessment.observations),
      ...(report.assessment.quoteHealth ? [`Quote health: ${report.assessment.quoteHealth.headline}.`, ...report.assessment.quoteHealth.details] : [])]
  };
}

const dollars = (value: number) => `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

function quoteFailureConclusion(point: SnapshotPoint): { headline: string; interpretation: string } {
  switch (point.quoteFailureKind) {
    case "no-route": return {
      headline: "Jupiter $1,000 route not returned",
      interpretation: "Jupiter did not return a usable route for this size at the current observation. Inspect a fresh quote before relying on an exit."
    };
    case "timeout-or-unreachable": return {
      headline: "Jupiter $1,000 quote check timed out or was unreachable",
      interpretation: "This is a transient quote-service failure. Retry shortly to check the $1,000 exit; this observation does not confirm route loss."
    };
    case "rate-limited": return {
      headline: "Jupiter $1,000 quote check rate-limited",
      interpretation: "This is a transient quote-service rate limit. Retry later to check the $1,000 exit; this observation does not confirm route loss."
    };
    case "missing-sizing-data": return {
      headline: "Jupiter $1,000 quote could not be sized",
      interpretation: "CoinGecko spot price or token decimals were missing or invalid. Refresh sizing data, then retry; no route request was made."
    };
    case "invalid-sizing": return {
      headline: "Jupiter $1,000 exit sizing invalid",
      interpretation: "The sized input could not be represented as a valid token amount. Verify the spot price, decimals, and exit size before retrying."
    };
    case "invalid-response": return {
      headline: "Jupiter $1,000 quote response failed validation",
      interpretation: "The returned quote could not be validated against the requested exit. Retry for a matching quote before relying on it."
    };
    case "service-rejected": return {
      headline: "Jupiter $1,000 quote request rejected by the service",
      interpretation: "The quote service rejected this request. Retry later; the rejection does not confirm route loss."
    };
    case "not-applicable": return {
      headline: "Jupiter $1,000 exit route not applicable",
      interpretation: "The input is already USDC, so a same-mint exit route is not applicable."
    };
    default: return {
      headline: "Jupiter $1,000 quote no longer available",
      interpretation: "The stored observation has no failure kind. Retry a fresh quote to establish the cause; this observation alone does not confirm route loss."
    };
  }
}

/** Compare observations of the same mint. A changed primary is not a comparable reserve series. */
export function compareSnapshots(previous: SnapshotPoint | null, current: SnapshotPoint): SnapshotComparison {
  const samePool = !!previous?.primaryPool && previous.primaryPool === current.primaryPool;
  const comparable = samePool && previous?.primaryReserveUsd !== null && previous?.primaryReserveUsd !== undefined
    && previous.primaryReserveUsd > 0 && current.primaryReserveUsd !== null && current.primaryReserveUsd >= 0;
  const reserveChangePct = comparable ? (current.primaryReserveUsd! - previous!.primaryReserveUsd!) / previous!.primaryReserveUsd! * 100 : null;
  const alerts: WatchAlert[] = [];
  const result = { previous, current, samePool, reserveChangePct, alerts };
  if (!previous || previous.mint !== current.mint || Date.parse(current.inspectedAt) <= Date.parse(previous.inspectedAt)) return { ...result, reserveChangePct: null };
  const add = (rule: AlertRule, headline: string, evidence: string, interpretation: string) => alerts.push({
    // Deterministic identity plus a database unique constraint makes replays idempotent.
    id: [current.mint, rule, previous.inspectedAt, current.inspectedAt].join(":"), mint: current.mint, rule,
    headline, evidence: [evidence, `Compared observations at ${previous.inspectedAt} and ${current.inspectedAt}.`],
    interpretation, previous, current, createdAt: current.inspectedAt
  });
  if (reserveChangePct !== null && reserveChangePct <= -25) add("RESERVE_DROP",
    `Primary pool reserve −${Math.abs(reserveChangePct).toFixed(1)}%`,
    `The same primary pool's total reserve fell from ${dollars(previous.primaryReserveUsd!)} to ${dollars(current.primaryReserveUsd!)} (both sides); the ≥25% decrease rule fired.`,
    "Exit conditions have deteriorated since the previous observation: the primary pool reports less reserve. Check a fresh route before relying on an exit; total reserve is not executable depth.");
  if (previous.status === "OBSERVE" && current.status === "ELEVATED ATTENTION") add("STATUS_ELEVATED",
    "Condition changed to ELEVATED ATTENTION", "Assessment changed from OBSERVE to ELEVATED ATTENTION under the documented reserve, turnover, or authority rules.",
    "New attention evidence appeared since the previous observation. Inspect the token to see the current assessment's underlying evidence.");
  if (alerts.some(alert => alert.rule === "STATUS_ELEVATED")) alerts.find(alert => alert.rule === "STATUS_ELEVATED")!.evidence.push(...current.assessmentEvidence);
  if (previous.primaryPool && !current.poolAddresses.includes(previous.primaryPool)) add("PRIMARY_POOL_DISAPPEARED",
    "Previous primary pool no longer returned", `The previous primary pool ${previous.primaryPool} is absent from the current returned pool records.`,
    "The previous liquidity reference is missing from the provider's first page. This may reflect pool removal or query ranking; it does not establish an on-chain pool closure.");
  if (previous.quote1000 === "available" && current.quote1000 === "unavailable") {
    const conclusion = quoteFailureConclusion(current);
    add("QUOTE_UNAVAILABLE", conclusion.headline,
      `The $1,000 quote changed from available to unavailable. ${quoteFailureLabel(current.quoteFailureKind)}: ${current.quoteReason ?? "no usable quote returned"}`,
      conclusion.interpretation);
  }
  return result;
}
