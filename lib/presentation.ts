import type { AuthorityEvidence, QuoteFailureKind } from "./types";

export const money = (value: number | null) => value == null ? "N/A" : `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
export const short = (value: string) => value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value;
export const time = (value: string | null) => value ? new Date(value).toLocaleString() : "Not checked yet";
export const authorityLabel = (value: AuthorityEvidence) => value.state === "unknown" ? "UNKNOWN" : value.state.toUpperCase();

const quoteFailureLabels: Record<QuoteFailureKind, string> = {
  "no-route": "No route returned",
  "timeout-or-unreachable": "Timed out or unreachable",
  "rate-limited": "Rate-limited",
  "missing-sizing-data": "Missing sizing data",
  "invalid-sizing": "Invalid exit sizing",
  "invalid-response": "Invalid quote response",
  "service-rejected": "Quote service rejected the request",
  "not-applicable": "Same-mint route not applicable"
};
export const quoteFailureLabel = (kind: QuoteFailureKind | null | undefined) => kind ? quoteFailureLabels[kind] : "Failure kind not recorded";

/** Signed internal comparison is always rendered as an absolute difference with direction. */
export function spotDifference(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "N/A";
  if (value === 0) return "At CoinGecko spot";
  return `${Math.abs(value).toFixed(4)}% ${value > 0 ? "below" : "above"} spot`;
}
