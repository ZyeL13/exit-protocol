/** Signed internal comparison is always rendered as an absolute difference with direction. */
export function spotDifference(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "N/A";
  if (value === 0) return "At CoinGecko spot";
  return `${Math.abs(value).toFixed(4)}% ${value > 0 ? "below" : "above"} spot`;
}
