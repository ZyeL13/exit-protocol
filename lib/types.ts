export type PoolEvidence = {
  address: string;
  name: string;
  dex: string;
  /** Total reserve of the pool (both sides), NOT token-side depth. */
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  transactions24h: number | null;
  /** True when the inspected token is the pool's base token. */
  isBaseTokenPool: boolean;
};

export type AuthorityEvidence = {
  state: "live" | "revoked" | "unknown";
  address: string | null;
};

export type TokenInfoEvidence = {
  source: string;
  endpoint: string;
  fetchedAt: string;
  available: boolean;
  holderCount: number | null;
  top10HolderSharePct: number | null;
  holdersUpdatedAt: string | null;
  mintAuthority: AuthorityEvidence;
  freezeAuthority: AuthorityEvidence;
  gtScore: number | null;
  honeypot: boolean | null;
  limitations: string[];
  providerAttributes: Record<string, unknown> | null;
};

export type InspectionData = {
  token: {
    address: string;
    name: string;
    symbol: string;
    decimals: number | null;
    decimalsSource: "token" | "info" | null;
    priceUsd: number | null;
    marketCapUsd: number | null;
    /** Sum of reserves across all pools containing this token (both sides). */
    totalReserveUsd: number | null;
    totalVolume24hUsd: number | null;
  };
  tokenInfo: TokenInfoEvidence;
  pools: PoolEvidence[];
  metrics: {
    poolCount: number;
    baseTokenPoolCount: number;
    /** Largest pool total reserve among base-token pools (fallback: all pools). */
    primaryLiquidityUsd: number | null;
    primaryVolume24hUsd: number | null;
    volumeToLiquidity: number | null;
    /** False when no base-token pool exists, so the primary pool is a quote-side pool. */
    primaryIsBaseTokenPool: boolean;
    tokenTotalReserveUsd: number | null;
    tokenTotalVolume24hUsd: number | null;
  };
};

export type ExitQuote = {
  sellUsd: number;
  source: "Jupiter Swap API v2 /order (quote only)";
  status: "available" | "unavailable";
  reason: string | null;
  inputAmountRaw: string | null;
  inputTokenAmount: number | null;
  /** Rounded-down input valued at the CoinGecko spot; may differ slightly from sellUsd. */
  spotValueUsd: number | null;
  outputUsdc: number | null;
  executionPriceUsd: number | null;
  /** (CoinGecko spot - implied execution price) / spot * 100. Negative means above spot. */
  priceImpactVsSpotPct: number | null;
  router: string | null;
  routeLabels: string[];
  feeBps: number | null;
  feeMint: string | null;
  quotedAt: string | null;
  primaryReserveUsd: number | null;
  sellToReservePct: number | null;
  comparison: string;
};

export type Assessment = {
  status: "INSUFFICIENT DATA" | "OBSERVE" | "ELEVATED ATTENTION";
  observations: string[];
  limitations: string[];
};

export type InspectionEvidence = InspectionData & {
  exitQuotes: ExitQuote[];
  assessment: Assessment;
  source: string;
  inspectedAt: string;
};

export type SnapshotStorage = {
  status: "stored" | "skipped" | "failed";
  reason: string;
};

export type InspectionReport = InspectionEvidence & { snapshotStorage: SnapshotStorage };
