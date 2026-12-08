import "server-only";
import type { InspectionData, PoolEvidence } from "@/lib/types";
import { parseTokenInfo, tokenDecimals } from "@/lib/token-info";
import { ConfigurationError, InspectionTimeoutError, NotFoundError, ServiceError } from "@/lib/errors";
import { requestSignal } from "@/lib/budget";
import { tokenText } from "@/lib/input";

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

async function cg(path: string, signal?: AbortSignal): Promise<Json> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new ConfigurationError("COINGECKO_API_KEY is missing");
  let response: Response;
  try { response = await fetch(`${BASE}${path}`, {
    headers: { [KEY_HEADER]: key, "accept": "application/json" },
    cache: "no-store",
    signal: requestSignal(signal, 8_000)
  }); } catch (error) {
    if (signal?.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) throw new InspectionTimeoutError();
    throw new ServiceError("Market data request failed. Retry shortly.");
  }
  if (!response.ok) {
    if (response.status === 404) throw new NotFoundError();
    if (response.status === 401 || response.status === 403) throw new ConfigurationError(`CoinGecko authentication rejected (HTTP ${response.status})`);
    if (response.status === 429) throw new ServiceError("CoinGecko rate limit reached. Wait briefly and try again.", 429);
    // Do not reflect upstream bodies: an authentication error can echo credentials.
    throw new ServiceError(`CoinGecko API error (${response.status}).`);
  }
  try { return await response.json(); }
  catch (error) {
    if (signal?.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) throw new InspectionTimeoutError();
    throw new ServiceError("Market data response could not be read. Retry shortly.");
  }
}

/** Start all market reads together; quote sizing can proceed before pools/info finish. */
export function startTokenInspection(address: string, signal?: AbortSignal) {
  const network = "solana";
  const infoPath = `/networks/${network}/tokens/${address}/info`;
  const tokenResponse = cg(`/networks/${network}/tokens/${address}`, signal);
  // include=dex is required: pool attributes carry NO dex field.
  // The DEX name lives in the `included` array (type "dex").
  const poolsResponse = cg(`/networks/${network}/tokens/${address}/pools?page=1&include=dex`, signal);
  // Optional evidence must not take a valid market-data inspection down.
  const tokenInfo = cg(infoPath, signal).then(
    response => parseTokenInfo(response, `${MARKET_SOURCE} /info`, `${BASE}${infoPath}`),
    (error: unknown) => parseTokenInfo(null, `${MARKET_SOURCE} /info`, `${BASE}${infoPath}`,
      error instanceof ServiceError ? error.message : "request timed out or failed")
  );
  const token = tokenResponse.then(async response => {
    const row = attrs(response.data);
    const decimalsFromToken = tokenDecimals(row.decimals);
    // Wait for optional /info only when the token response lacks usable decimals.
    const decimalsFromInfo = decimalsFromToken === null ? tokenDecimals((await tokenInfo).providerAttributes?.decimals) : null;
    return {
      address,
      name: tokenText(String(row.name ?? row.name_en ?? "Unknown token")),
      symbol: tokenText(String(row.symbol ?? "UNKNOWN").toUpperCase()),
      decimals: decimalsFromToken ?? decimalsFromInfo,
      decimalsSource: decimalsFromToken !== null ? "token" as const : decimalsFromInfo !== null ? "info" as const : null,
      priceUsd: numberOrNull(row.price_usd),
      marketCapUsd: numberOrNull(row.market_cap_usd),
      totalReserveUsd: numberOrNull(row.total_reserve_in_usd),
      totalVolume24hUsd: numberOrNull(row.volume_usd?.h24)
    };
  });
  const data = Promise.all([tokenResponse, token, poolsResponse, tokenInfo]).then(([response, readyToken, pools, info]) =>
    inspectionData(response, readyToken, pools, info));
  return { token, data };
}

export function inspectToken(address: string, signal?: AbortSignal): Promise<InspectionData> {
  return startTokenInspection(address, signal).data;
}

function inspectionData(tokenResponse: Json, token: InspectionData["token"], poolsResponse: Json, tokenInfo: InspectionData["tokenInfo"]): InspectionData {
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
      isBaseTokenPool: typeof baseId === "string" && baseId === `solana_${token.address}`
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
  const tokenTotalReserve = token.totalReserveUsd;
  const tokenTotalVolume = token.totalVolume24hUsd;

  if (!tokenResponse.data && pools.length === 0) throw new NotFoundError("No token or pool data found for this address.");

  return {
    token,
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
