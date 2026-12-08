import "server-only";
import { buildAssessment } from "@/lib/analyzer";
import { startTokenInspection, MARKET_SOURCE } from "@/lib/coingecko";
import { getExitQuotes, withReserveContext } from "@/lib/jupiter";
import { acquireColdSlot, CACHE_MS } from "@/lib/limits";
import { marketCapTier } from "@/lib/market-cap";
import { queueSnapshot } from "@/lib/snapshot";
import type { InspectionReport } from "@/lib/types";

type Entry = { expires: number; full: boolean; report: InspectionReport };
const globalCache = globalThis as typeof globalThis & { exitCache?: Map<string, Entry> };
const cache = globalCache.exitCache ??= new Map<string, Entry>();

export async function inspect(address: string, signal: AbortSignal, options: { monitor?: boolean; slotHeld?: boolean } = {}): Promise<InspectionReport> {
  signal.throwIfAborted();
  const now = Date.now();
  for (const [mint, value] of cache) if (value.expires <= now) cache.delete(mint);
  const hit = cache.get(address);
  if (hit && (hit.full || options.monitor)) return {
    ...hit.report, cache: { ...hit.report.cache, hit: true },
    snapshotStorage: { status: "skipped", reason: "60-second mint cache hit. No new snapshot was inserted." }
  };
  const release = options.slotHeld ? () => {} : acquireColdSlot(signal);
  try {
    const pending = startTokenInspection(address, signal);
    const [raw, quotes] = await Promise.all([
      pending.data,
      pending.token.then(token => getExitQuotes({ token }, signal, options.monitor ? [1_000] : undefined))
    ]);
    const exitQuotes = quotes.map(quote => withReserveContext(quote, raw.metrics.primaryLiquidityUsd));
    signal.throwIfAborted();
    const evidence = {
      ...raw, marketCapTier: marketCapTier(raw.token.marketCapUsd), exitQuotes,
      assessment: buildAssessment(raw, exitQuotes), inspectedAt: new Date().toISOString(),
      source: `${MARKET_SOURCE} + Jupiter Swap API v2 (read-only quotes)`
    };
    const expires = Date.now() + CACHE_MS;
    const report: InspectionReport = {
      ...evidence,
      snapshotStorage: options.monitor ? { status: "skipped", reason: "Watch check commits the snapshot and alerts together." } : queueSnapshot(evidence),
      cache: { hit: false, expiresAt: new Date(expires).toISOString() }
    };
    signal.throwIfAborted();
    // A monitor result must not become a cache hit before its atomic commit.
    if (!options.monitor) cacheInspection(report, true);
    return report;
  } finally { release(); }
}

export function cacheInspection(report: InspectionReport, full = false) {
  if (cache.size >= 64 && !cache.has(report.token.address)) cache.delete(cache.keys().next().value!);
  cache.set(report.token.address, { report, expires: Date.parse(report.cache.expiresAt), full });
}
