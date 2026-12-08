/** Presentation categories only; assessment and monitoring never use these tiers. */
export const MARKET_CAP_TIERS = [
  "<$100K", "$100K–$500K", "$500K–$1M", "$1M–$5M", "$5M–$10M", "$10M–$50M", ">$50M"
] as const;

export type MarketCapTier = typeof MARKET_CAP_TIERS[number] | "unknown";

export const MARKET_CAP_GROUPING_NOTE = "Market cap is a grouping only, never a direct liquidity indicator. Categories do not rank tokens or assign a score.";

/** Lower bounds are inclusive; exactly $50M stays in $10M–$50M. */
export function marketCapTier(marketCapUsd: number | null): MarketCapTier {
  if (marketCapUsd === null || !Number.isFinite(marketCapUsd) || marketCapUsd < 0) return "unknown";
  if (marketCapUsd < 100_000) return MARKET_CAP_TIERS[0];
  if (marketCapUsd < 500_000) return MARKET_CAP_TIERS[1];
  if (marketCapUsd < 1_000_000) return MARKET_CAP_TIERS[2];
  if (marketCapUsd < 5_000_000) return MARKET_CAP_TIERS[3];
  if (marketCapUsd < 10_000_000) return MARKET_CAP_TIERS[4];
  if (marketCapUsd <= 50_000_000) return MARKET_CAP_TIERS[5];
  return MARKET_CAP_TIERS[6];
}
