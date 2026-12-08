import { buildAssessment } from "../lib/analyzer";
import { marketCapTier } from "../lib/market-cap";
import { parseTokenInfo } from "../lib/token-info";
import type { ExitQuote, InspectionEvidence, InspectionReport } from "../lib/types";
import type { WatchStore } from "../lib/watch-store";
import type { WatchedToken, WatchAlert } from "../lib/types";

export const FIXTURE_MINT = "So11111111111111111111111111111111111111112";

export function evidence(reserve = 120_000, inspectedAt = "2026-12-08T12:00:00.000Z", mint = FIXTURE_MINT): InspectionEvidence {
  const quote: ExitQuote = {
    sellUsd: 1_000, source: "Jupiter Swap API v2 /order (quote only)", status: "available", reason: null, failureKind: null,
    inputAmountRaw: "10000000000", inputTokenAmount: 10, spotValueUsd: 1_000, outputUsdc: 999, executionPriceUsd: 99.9,
    priceImpactVsSpotPct: 0.1, router: "fixture", routeLabels: [], feeBps: null, feeMint: null, quotedAt: inspectedAt,
    primaryReserveUsd: reserve, sellToReservePct: 1_000 / reserve * 100, comparison: "Controlled fixture; not a market observation."
  };
  const data = {
    token: { address: mint, name: "Controlled fixture", symbol: "FIXTURE", decimals: 9, decimalsSource: "token" as const,
      priceUsd: 100, marketCapUsd: null, totalReserveUsd: reserve, totalVolume24hUsd: reserve },
    tokenInfo: parseTokenInfo({ data: { attributes: { mint_authority: "no", freeze_authority: "no", is_honeypot: false } } }, "fixture /info", "/fixture", undefined),
    pools: [{ address: "fixture-pool", name: "FIXTURE / USDC", dex: "Fixture", liquidityUsd: reserve, volume24hUsd: reserve,
      priceUsd: 100, transactions24h: 10, isBaseTokenPool: true }],
    metrics: { poolCount: 1, baseTokenPoolCount: 1, primaryLiquidityUsd: reserve, primaryVolume24hUsd: reserve, volumeToLiquidity: 1,
      primaryIsBaseTokenPool: true, tokenTotalReserveUsd: reserve, tokenTotalVolume24hUsd: reserve }
  };
  return { ...data, marketCapTier: marketCapTier(data.token.marketCapUsd), exitQuotes: [quote], assessment: buildAssessment(data, [quote]), source: "CONTROLLED FIXTURE · NOT LIVE DATA", inspectedAt };
}

export function inspection(report = evidence(), hit = false): InspectionReport {
  return { ...report, cache: { hit, expiresAt: new Date(Date.now() + 60_000).toISOString() }, snapshotStorage: { status: "skipped", reason: "fixture" } };
}

/** Test-only store: same identity/replay contract, never contacts a service. */
export function memoryWatch(mints = [FIXTURE_MINT]) {
  const histories = new Map<string, InspectionEvidence[]>();
  const savedAlerts = new Map<string, WatchAlert>();
  const tokens: WatchedToken[] = mints.map(mint => ({ mint, active: true, addedAt: "2026-12-08T11:00:00Z", lastCheckedAt: null }));
  let claimed = false;
  let inserts = 0;
  const store: WatchStore = {
    mode: "local fallback", async list() { return tokens.map(token => ({ ...token })); },
    async add() {}, async history(mint) { return histories.get(mint) ?? []; },
    async alerts() { return [...savedAlerts.values()]; },
    async claimCheck() { if (claimed) return false; claimed = true; return true; },
    async commit(mint, report, previousAt, alerts, checkedAt) {
      const rows = histories.get(mint) ?? [];
      if (rows[0]?.inspectedAt !== report.inspectedAt) {
        if ((rows[0]?.inspectedAt ?? null) !== previousAt) throw new Error("stale history");
        histories.set(mint, [report, ...rows].slice(0, 2)); inserts++;
      }
      for (const alert of alerts) savedAlerts.set(alert.id, alert);
      tokens.find(token => token.mint === mint)!.lastCheckedAt = checkedAt;
    }
  };
  return { store, histories, savedAlerts, tokens, inserts: () => inserts, nextWindow: () => { claimed = false; } };
}
