import "server-only";
import type { InspectionData, PoolEvidence } from "@/lib/types";
import { parseTokenInfo, tokenDecimals } from "@/lib/token-info";

// FIX 1 — base URL was mixed up: api.coingecko.com is the Demo tier
// (x-cg-demo-api-key). An Analyst / Pro key must go to pro-api.
// Default is now the Pro base; override only for local testing, e.g.
// COINGECKO_BASE_URL=https://api.geckoterminal.com/api/v2
const BASE =
  process.env.COINGECKO_BASE_URL?.replace(/\/$/, "") ||
  "https://pro-api.coingecko.com/api/v3/onchain";
const IS_PRO_BASE = BASE.includes("pro-api.coingecko.com");
const KEY_HEADER = IS_PRO_BASE ? "x-cg-pro-api-key" : "x-cg-demo-api-key";
export const MARKET_SOURCE = BASE.includes("api.geckoterminal.com")
  ? "GeckoTerminal API (CoinGecko Onchain stand-in)"
  : "CoinGecko Onchain DEX API";

type Json = Record<string, any>;

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function attrs(row: any): Json {
  return row && typeof row === "object" && row.attributes ? row.attributes : {};
}
function humanizeDexId(id: string): string {
  return id
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

async function cg(path: string): Promise<Json> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("COINGECKO_API_KEY is missing. Add your CoinGecko Analyst API key to .env.local.");
  const response = await fetch(`${BASE}${path}`, {
    headers: { [KEY_HEADER]: key, "accept": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) {
    if (response.status === 404) throw new Error("Token or pool data was not found by CoinGecko.");
    if (response.status === 401) throw new Error("CoinGecko rejected the API key (401). Check the key and that the base URL matches its plan: Pro/Analyst keys use pro-api.coingecko.com.");
    if (response.status === 429) throw new Error("CoinGecko rate limit reached. Wait briefly and try again.");
    // Do not reflect upstream bodies: an authentication error can echo credentials.
    throw new Error(`CoinGecko API error (${response.status}).`);
  }
  return response.json();
}

export async function inspectToken(address: string): Promise<InspectionData> {
  const network = "solana";
  const infoPath = `/networks/${network}/tokens/${address}/info`;
  const [tokenResponse, poolsResponse, infoResult] = await Promise.all([
    cg(`/networks/${network}/tokens/${address}`),
    // include=dex is required: pool attributes carry NO dex field.
    // The DEX name lives in the `included` array (type "dex").
    cg(`/networks/${network}/tokens/${address}/pools?page=1&include=dex`),
    // Optional evidence must not take a valid market-data inspection down.
    cg(infoPath).then(
      (response) => ({ response, reason: undefined }),
      (error: unknown) => ({ response: null, reason: error instanceof Error && error.name !== "TimeoutError"
        ? error.message : "request timed out or failed" })
    )
  ]);

  const token = attrs(tokenResponse.data);
  const tokenInfo = parseTokenInfo(infoResult.response, `${MARKET_SOURCE} /info`, `${BASE}${infoPath}`, infoResult.reason);
  const decimalsFromToken = tokenDecimals(token.decimals);
  const decimalsFromInfo = tokenDecimals(tokenInfo.providerAttributes?.decimals);

  // FIX 2 — resolve DEX names from `included`, fallback to the
  // relationships.dex id (e.g. "raydium-clmm" -> "Raydium Clmm").
  const dexNames = new Map<string, string>();
  if (Array.isArray(poolsResponse.included)) {
    for (const item of poolsResponse.included) {
      if (item?.type === "dex" && typeof item.id === "string") {
        const name = item.attributes?.name;
        if (typeof name === "string" && name) dexNames.set(item.id, name);
      }
    }
  }

  const poolRows: any[] = Array.isArray(poolsResponse.data) ? poolsResponse.data : [];
  const pools: PoolEvidence[] = poolRows.map((row) => {
    const a = attrs(row);
    const tx = a.transactions?.h24;
    const buys = numberOrNull(tx?.buys);
    const sells = numberOrNull(tx?.sells);
    const dexId = row?.relationships?.dex?.data?.id;
    const dex =
      (typeof dexId === "string" && dexNames.get(dexId)) ||
      (typeof dexId === "string" ? humanizeDexId(dexId) : "Unknown DEX");
    // relationships ids are "solana_<mint>"
    const baseId = row?.relationships?.base_token?.data?.id;
    return {
      address: String(a.address ?? a.pool_address ?? row.id ?? ""),
      name: String(a.name ?? "Unknown pool"),
      dex,
      liquidityUsd: numberOrNull(a.reserve_in_usd ?? a.total_reserve_in_usd),
      volume24hUsd: numberOrNull(a.volume_usd?.h24 ?? a.volume_24h_usd),
      priceUsd: numberOrNull(a.base_token_price_usd ?? a.price_usd),
      transactions24h: buys !== null && sells !== null ? buys + sells : null,
      isBaseTokenPool: typeof baseId === "string" && baseId === `solana_${address}`
    };
  }).sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1));

  // FIX 3 — "primary pool" must not be a quote-side pool.
  // reserve_in_usd is the pool's TOTAL reserve (both sides), so the
  // largest pool overall can be a pool where this token is only the
  // quote asset (e.g. wSOL's largest pool is MONERO/SOL). Prefer the
  // largest pool where the inspected token is the base token; only
  // fall back to the largest overall pool when none exists, and flag it.
  const basePools = pools.filter((p) => p.isBaseTokenPool);
  const primary = (basePools[0] ?? pools[0]) ?? null;
  const primaryLiquidity = primary?.liquidityUsd ?? null;
  const primaryVolume = primary?.volume24hUsd ?? null;
  const tokenTotalReserve = numberOrNull(token.total_reserve_in_usd);
  const tokenTotalVolume = numberOrNull(token.volume_usd?.h24);

  if (!tokenResponse.data && pools.length === 0) throw new Error("No token or pool data found for this address.");

  return {
    token: {
      address,
      name: String(token.name ?? token.name_en ?? "Unknown token"),
      symbol: String(token.symbol ?? "UNKNOWN").toUpperCase(),
      decimals: decimalsFromToken ?? decimalsFromInfo,
      decimalsSource: decimalsFromToken !== null ? "token" : decimalsFromInfo !== null ? "info" : null,
      priceUsd: numberOrNull(token.price_usd),
      marketCapUsd: numberOrNull(token.market_cap_usd),
      totalReserveUsd: tokenTotalReserve,
      totalVolume24hUsd: tokenTotalVolume
    },
    tokenInfo,
    pools,
    metrics: {
      poolCount: pools.length,
      baseTokenPoolCount: basePools.length,
      primaryLiquidityUsd: primaryLiquidity,
      primaryVolume24hUsd: primaryVolume,
      volumeToLiquidity: primaryLiquidity && primaryVolume !== null ? primaryVolume / primaryLiquidity : null,
      primaryIsBaseTokenPool: primary?.isBaseTokenPool ?? false,
      tokenTotalReserveUsd: tokenTotalReserve,
      tokenTotalVolume24hUsd: tokenTotalVolume
    }
  };
}
