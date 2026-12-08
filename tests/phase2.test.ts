import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { buildAssessment } from "../lib/analyzer";
import { inspectToken } from "../lib/coingecko";
import { getExitQuotes, sellAmountInBaseUnits, USDC_MINT } from "../lib/jupiter";
import { parseTokenInfo } from "../lib/token-info";
import { storeSnapshot } from "../lib/supabase";
import type { InspectionData, InspectionEvidence } from "../lib/types";

const MINT = "So11111111111111111111111111111111111111112";
const originalFetch = globalThis.fetch;
const originalEnv = {
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  COINGECKO_API_KEY: process.env.COINGECKO_API_KEY
};
afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function data(reserve = 14_320_000, ratio = 5.59, pools = 20): InspectionData {
  return {
    token: { address: MINT, name: "Wrapped SOL", symbol: "SOL", decimals: 9, decimalsSource: "token", priceUsd: 100, marketCapUsd: null, totalReserveUsd: reserve, totalVolume24hUsd: reserve * ratio },
    tokenInfo: parseTokenInfo({ data: { attributes: {
      holders: { count: 4_366_807, distribution_percentage: { top_10: "59.0612" }, last_updated: "2026-12-08T10:34:55Z" },
      mint_authority: "no", freeze_authority: "no", gt_score: 89.6103896103896, is_honeypot: "unknown"
    } } }, "CoinGecko /info", "/info"),
    pools: Array.from({ length: pools }, (_, i) => ({ address: `pool-${i}`, name: "SOL / USDC", dex: "Orca", liquidityUsd: reserve, volume24hUsd: reserve * ratio, priceUsd: 100, transactions24h: 10, isBaseTokenPool: true })),
    metrics: { poolCount: pools, baseTokenPoolCount: pools, primaryLiquidityUsd: reserve, primaryVolume24hUsd: reserve * ratio, volumeToLiquidity: ratio, primaryIsBaseTokenPool: true, tokenTotalReserveUsd: reserve, tokenTotalVolume24hUsd: reserve * ratio }
  };
}

function report(): InspectionEvidence {
  const raw = data();
  return { ...raw, marketCapTier: "unknown", assessment: buildAssessment(raw), exitQuotes: [], source: "test fixture", inspectedAt: "2026-12-08T10:35:00Z" };
}

test("wSOL reference: 5.59x, $14.32M, 20 pools changes from legacy ELEVATED to OBSERVE with a reason", () => {
  const raw = data();
  assert.equal(raw.metrics.volumeToLiquidity! > 5, true, "legacy rule fired");
  const result = buildAssessment(raw);
  assert.equal(result.status, "OBSERVE");
  assert.match(result.observations.join(" "), /High turnover alone does not elevate.*Deep, multi-pool quote assets such as wSOL/);
});

test("thin high-turnover pool remains elevated even with many pools; few-pool trigger remains", () => {
  assert.equal(buildAssessment(data(50_000, 5.59, 20)).status, "ELEVATED ATTENTION");
  assert.equal(buildAssessment(data(5_000_000, 5.59, 2)).status, "ELEVATED ATTENTION");
  assert.equal(buildAssessment(data(9_999, 0.1, 20)).status, "ELEVATED ATTENTION");
});

test("turnover boundaries use >5, <$100K, and <=2 returned pools", () => {
  assert.equal(buildAssessment(data(99_999, 5, 3)).status, "OBSERVE");
  assert.equal(buildAssessment(data(99_999, 5.001, 3)).status, "ELEVATED ATTENTION");
  assert.equal(buildAssessment(data(100_000, 5.001, 3)).status, "OBSERVE");
  assert.equal(buildAssessment(data(100_000, 5.001, 2)).status, "ELEVATED ATTENTION");
});

test("real /info shape preserves provider values; unknown honeypot never becomes false", () => {
  const info = data().tokenInfo;
  assert.equal(info.holderCount, 4_366_807);
  assert.equal(info.top10HolderSharePct, 59.0612);
  assert.deepEqual(info.mintAuthority, { state: "revoked", address: null });
  assert.equal(info.gtScore, 89.6103896103896);
  assert.equal(info.honeypot, null);
  assert.match(info.limitations.join(" "), /unknown.*does not mean false/);
  const missing = parseTokenInfo({}, "CoinGecko /info", "/info", "HTTP 429");
  assert.equal(missing.available, false);
  assert.equal(missing.holderCount, null);
  assert.equal(missing.top10HolderSharePct, null);
  assert.equal(missing.mintAuthority.state, "unknown");
  assert.equal(missing.limitations.length, 7);
});

test("live authorities and honeypot evidence appear in observations and status", () => {
  const raw = data();
  raw.tokenInfo = parseTokenInfo({ data: { attributes: { mint_authority: MINT, freeze_authority: "yes", is_honeypot: true } } }, "CoinGecko /info", "/info");
  const result = buildAssessment(raw);
  assert.equal(result.status, "ELEVATED ATTENTION");
  assert.match(result.observations.join(" "), /mint authority is still live/);
  assert.match(result.observations.join(" "), /freeze authority is still live/);
  assert.match(result.observations.join(" "), /honeypot flag is TRUE/);
});

test("base amounts floor precisely, including scientific spot prices and amounts beyond Number safe integers", () => {
  assert.equal(sellAmountInBaseUnits(100, 60, 9), "1666666666");
  assert.equal(sellAmountInBaseUnits(100, 0.0000001, 9), "1000000000000000000");
  assert.equal(sellAmountInBaseUnits(100, 100, 18), "1000000000000000000");
  assert.throws(() => sellAmountInBaseUnits(100, 0, 9), /spot price/);
  assert.throws(() => sellAmountInBaseUnits(100, 1e-12, 18), /64-bit/);
  assert.throws(() => sellAmountInBaseUnits(100, 1000, 0), /below one/);
});

test("quotes use exact read-only v2 requests and actual input for impact; one failed size preserves the others", async () => {
  const requests: URL[] = [];
  const times: number[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    requests.push(url);
    times.push(Date.now());
    assert.equal(url.origin + url.pathname, "https://api.jup.ag/swap/v2/order");
    assert.deepEqual([...url.searchParams.keys()].sort(), ["amount", "inputMint", "outputMint"]);
    assert.equal(init?.method ?? "GET", "GET");
    assert.equal(url.searchParams.get("inputMint"), MINT);
    assert.equal(url.searchParams.get("outputMint"), USDC_MINT);
    assert.equal(new Headers(init?.headers).has("x-api-key"), false);
    if (requests.length === 2) return Response.json({ error: "NO_ROUTE" }, { status: 404 });
    return Response.json({ inputMint: MINT, outputMint: USDC_MINT, inAmount: url.searchParams.get("amount"), outAmount: requests.length === 1 ? "99000000" : "10050000000", transaction: null, router: "metis", feeBps: 2, routePlan: [{ swapInfo: { label: "Orca" } }] });
  };
  const quotes = await getExitQuotes(data());
  assert.deepEqual(quotes.map(q => q.status), ["available", "unavailable", "available"]);
  assert.equal(quotes[0].inputAmountRaw, "1000000000");
  assert.equal(quotes[0].outputUsdc, 99);
  assert.equal(quotes[0].executionPriceUsd, 99);
  assert.equal(quotes[0].priceImpactVsSpotPct, 1);
  assert.deepEqual(quotes[0].routeLabels, ["Orca"]);
  assert.match(quotes[1].reason!, /HTTP 404/);
  assert.equal(quotes[1].outputUsdc, null);
  assert.equal(quotes[2].priceImpactVsSpotPct, -0.5);
  assert.match(quotes[2].comparison, /above.*CoinGecko spot/);
  assert.ok(times[1] - times[0] >= 2_000 && times[2] - times[1] >= 2_000, "keyless quote requests must be paced");
});

test("missing decimals and spot produce explicit unavailable sizes with no Jupiter requests", async () => {
  globalThis.fetch = async () => { throw new Error("must not fetch"); };
  const raw = data();
  raw.token.decimals = null;
  const quotes = await getExitQuotes(raw);
  assert.equal(quotes.length, 3);
  assert.ok(quotes.every(q => q.status === "unavailable" && q.outputUsdc === null && q.reason?.includes("decimals")));
  raw.token.priceUsd = null;
  assert.ok((await getExitQuotes(raw)).every(q => q.reason?.includes("spot price")));
});

test("CoinGecko resolves DEX includes, prefers a base pool, and falls back to /info decimals", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/info")) return Response.json({ data: { attributes: { decimals: 9, mint_authority: "no" } } });
    if (url.pathname.endsWith("/pools")) {
      assert.equal(url.searchParams.get("include"), "dex");
      return Response.json({ data: [
        { attributes: { address: "quote-pool", name: "OTHER / SOL", reserve_in_usd: "99000000", volume_usd: { h24: "100000000" } }, relationships: { base_token: { data: { id: "solana_other" } }, dex: { data: { id: "orca" } } } },
        { attributes: { address: "base-pool", name: "SOL / USDC", reserve_in_usd: "14320000", volume_usd: { h24: "80000000" } }, relationships: { base_token: { data: { id: `solana_${MINT}` } }, dex: { data: { id: "orca" } } } }
      ], included: [{ id: "orca", type: "dex", attributes: { name: "Orca" } }] });
    }
    return Response.json({ data: { attributes: { name: "Wrapped SOL", symbol: "SOL", price_usd: "60" } } });
  };
  const result = await inspectToken(MINT);
  assert.equal(result.token.decimals, 9);
  assert.equal(result.token.decimalsSource, "info");
  assert.equal(result.metrics.primaryLiquidityUsd, 14_320_000);
  assert.equal(result.metrics.primaryIsBaseTokenPool, true);
  assert.ok(result.pools.every(pool => pool.dex === "Orca"));
});

test("unavailable /info fails soft while market evidence and unknown decimals survive", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/info")) return Response.json({}, { status: 429 });
    if (url.pathname.endsWith("/pools")) return Response.json({ data: [] });
    return Response.json({ data: { attributes: { name: "Token", price_usd: "1" } } });
  };
  const result = await inspectToken(MINT);
  assert.equal(result.tokenInfo.available, false);
  assert.equal(result.token.decimals, null);
  assert.match(result.tokenInfo.limitations.join(" "), /rate limit/);
});

test("snapshot storage skips missing environment without making a request", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  globalThis.fetch = async () => { throw new Error("must not fetch"); };
  const result = await storeSnapshot(report());
  assert.equal(result.status, "skipped");
  assert.match(result.reason, /Service configuration error/);
  assert.doesNotMatch(result.reason, /SUPABASE/);
});

test("snapshot writes exactly one schema-matching row with full evidence, entirely server-side", async () => {
  process.env.SUPABASE_URL = "https://snapshot-fixture.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-not-a-real-service-role-key";
  const evidence = report();
  let writes = 0;
  globalThis.fetch = async (input, init) => {
    writes++;
    assert.equal(String(input), "https://snapshot-fixture.invalid/rest/v1/token_snapshots");
    assert.equal(init?.method, "POST");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("content-profile"), "public");
    assert.equal(headers.get("apikey"), process.env.SUPABASE_SERVICE_ROLE_KEY);
    const row = JSON.parse(String(init?.body));
    assert.deepEqual(Object.keys(row).sort(), ["assessment_status", "evidence", "inspected_at", "pool_count", "primary_liquidity_usd", "primary_volume_24h_usd", "token_address", "token_name", "token_symbol"].sort());
    assert.deepEqual(row.evidence, evidence);
    assert.equal(row.inspected_at, evidence.inspectedAt);
    assert.equal(row.token_address, MINT);
    return new Response(null, { status: 201 });
  };
  assert.equal((await storeSnapshot(evidence)).status, "stored");
  assert.equal(writes, 1);
});

test("snapshot rejection and network failure fail soft without reflecting an echoed credential", async () => {
  process.env.SUPABASE_URL = "https://snapshot-fixture.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-secret-must-not-be-reflected";
  globalThis.fetch = async () => Response.json({ code: "42501", message: process.env.SUPABASE_SERVICE_ROLE_KEY }, { status: 403 });
  const rejected = await storeSnapshot(report());
  assert.equal(rejected.status, "failed");
  assert.match(rejected.reason, /permission denied or row-level security/);
  assert.equal(JSON.stringify(rejected).includes(process.env.SUPABASE_SERVICE_ROLE_KEY!), false);
  globalThis.fetch = async () => { throw new Error(process.env.SUPABASE_SERVICE_ROLE_KEY); };
  const failed = await storeSnapshot(report());
  assert.equal(failed.status, "failed");
  assert.equal(JSON.stringify(failed).includes(process.env.SUPABASE_SERVICE_ROLE_KEY!), false);
});
