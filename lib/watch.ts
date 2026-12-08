import "server-only";
import { withBudget } from "@/lib/budget";
import { publicError, ServiceError } from "@/lib/errors";
import { cacheInspection, inspect } from "@/lib/inspection";
import { acquireColdSlot, chargeRequest } from "@/lib/limits";
import { compareSnapshots, snapshotPoint, WATCH_LIMIT, WATCH_NOTICE } from "@/lib/monitor";
import { watchStore, type WatchStore } from "@/lib/watch-store";
import type { CheckResult, WatchList } from "@/lib/types";

export async function listWatch(store: WatchStore): Promise<WatchList> {
  const [tokens, alerts] = await Promise.all([store.list(), store.alerts()]);
  return {
    mode: store.mode, limit: WATCH_LIMIT,
    notice: `${WATCH_NOTICE}${store.mode === "local fallback" ? " LOCAL FALLBACK: volatile development memory; lost on restart and isolated per process. No daily scheduling locally." : ""}`,
    alerts, tokens: await Promise.all(tokens.map(async token => {
      const [current, previous] = (await store.history(token.mint)).map(snapshotPoint);
      return { ...token, latest: current ?? null, comparison: current ? compareSnapshots(previous ?? null, current) : null,
        alertCount: alerts.filter(alert => alert.mint === token.mint).length };
    }))
  };
}

type Inspector = typeof inspect;
/** Injectable dependencies keep deterioration tests off real APIs and storage. */
export async function checkWatch(store: WatchStore, signal: AbortSignal, inspector: Inspector = inspect): Promise<CheckResult> {
  const release = acquireColdSlot(signal);
  try {
    const tokens = await store.list();
    const checkedAt = new Date().toISOString();
    if (!tokens.length) return { mode: store.mode, notice: "Add a mint before checking.", checkedAt, cached: false, results: [] };
    if (!await store.claimCheck()) return { mode: store.mode,
      notice: "A shared check already started within 60 seconds. No upstream requests or new alerts were made. Wait one minute for a fresh comparison.",
      checkedAt, cached: true, results: [] };
    const results = await Promise.all(tokens.map(async token => {
      try {
        const [history, report] = await Promise.all([
          store.history(token.mint),
          inspector(token.mint, signal, { monitor: true, slotHeld: true })
        ]);
        signal.throwIfAborted();
        const current = snapshotPoint(report);
        const latest = history[0] ? snapshotPoint(history[0]) : null;
        if (latest && Date.parse(latest.inspectedAt) > Date.parse(current.inspectedAt)) throw new ServiceError("Cached evidence predates the stored observation. Retry after the cache expires.", 409);
        const duplicate = latest?.inspectedAt === current.inspectedAt;
        const previous = duplicate ? history[1] ? snapshotPoint(history[1]) : null : latest;
        const comparison = compareSnapshots(previous, current);
        if (duplicate && token.lastCheckedAt && Date.parse(token.lastCheckedAt) >= Date.parse(current.inspectedAt)) comparison.alerts = [];
        await store.commit(token.mint, report, previous?.inspectedAt ?? null, comparison.alerts, new Date().toISOString());
        signal.throwIfAborted();
        if (!report.cache.hit) cacheInspection(report);
        return { mint: token.mint, outcome: duplicate || report.cache.hit ? "cached" as const : "checked" as const, comparison };
      } catch (error) {
        signal.throwIfAborted();
        return { mint: token.mint, outcome: "failed" as const, comparison: null, error: publicError(error).error };
      }
    }));
    return { mode: store.mode, notice: "Checked every active mint. Only the $1,000 route is requested during monitoring. Unchanged observations create no alert.", checkedAt, cached: false, results };
  } finally { release(); }
}

export function runWatchCheck(ip: string): Promise<CheckResult> {
  // The two-mint cap bounds a cold check to 6 market reads and 2 paced quotes.
  chargeRequest(ip, WATCH_LIMIT);
  return withBudget(signal => checkWatch(watchStore(signal), signal));
}
