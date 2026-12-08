import "server-only";
import { ServiceError } from "@/lib/errors";
import { WATCH_LIMIT } from "@/lib/monitor";
import { localHistory, rememberSnapshot, snapshotHistory, storageClient } from "@/lib/supabase";
import type { InspectionEvidence, WatchedToken, WatchAlert, WatchList } from "@/lib/types";

export interface WatchStore {
  mode: WatchList["mode"];
  list(): Promise<WatchedToken[]>;
  add(mint: string): Promise<void>;
  history(mint: string): Promise<InspectionEvidence[]>;
  alerts(): Promise<WatchAlert[]>;
  claimCheck(): Promise<boolean>;
  commit(mint: string, report: InspectionEvidence, previousAt: string | null, alerts: WatchAlert[], checkedAt: string): Promise<void>;
}

type Local = { tokens: Map<string, WatchedToken>; alerts: Map<string, WatchAlert>; nextCheck: number };
const localState = globalThis as typeof globalThis & { exitWatch?: Local };
const local = localState.exitWatch ??= { tokens: new Map(), alerts: new Map(), nextCheck: 0 };

/** Development fallback only when both storage credentials are absent. Never masks a production/schema error. */
export function watchStore(signal?: AbortSignal): WatchStore {
  if (!process.env.SUPABASE_URL && !process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NODE_ENV !== "production") return {
    mode: "local fallback",
    async list() { return [...local.tokens.values()].filter(row => row.active); },
    async add(mint) {
      if (local.tokens.has(mint)) return;
      if (local.tokens.size >= WATCH_LIMIT) throw new ServiceError("The shared watchlist is full (2 mints).", 409);
      local.tokens.set(mint, { mint, active: true, addedAt: new Date().toISOString(), lastCheckedAt: null });
    },
    async history(mint) { return localHistory(mint); },
    async alerts() { return [...local.alerts.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50); },
    async claimCheck() {
      if (local.nextCheck > Date.now()) return false;
      local.nextCheck = Date.now() + 60_000;
      return true;
    },
    async commit(mint, report, previousAt, alerts, checkedAt) {
      signal?.throwIfAborted();
      const latest = localHistory(mint)[0];
      if (latest?.inspectedAt !== report.inspectedAt && (latest?.inspectedAt ?? null) !== previousAt) throw new ServiceError("Snapshot history changed during the check. Retry shortly.", 409);
      if (latest?.inspectedAt !== report.inspectedAt) {
        rememberSnapshot(report);
      }
      for (const alert of alerts) local.alerts.set(alert.id, alert);
      while (local.alerts.size > 50) local.alerts.delete(local.alerts.keys().next().value!);
      const token = local.tokens.get(mint);
      if (token) token.lastCheckedAt = checkedAt;
    }
  };
  const client = storageClient(signal);
  function rejected(error: { code?: string } | null): void {
    if (!error) return;
    // Deliberately exclude upstream messages, details, URLs, and request objects.
    console.error("[watch storage] request rejected", /^[A-Z0-9]{4,8}$/.test(error.code ?? "") ? error.code : "unknown");
    if (error.code === "23514") throw new ServiceError("The shared watchlist is full (2 mints).", 409);
    if (error.code === "40001") throw new ServiceError("Snapshot history changed during the check. Retry shortly.", 409);
    if (error.code === "PGRST202" || error.code === "PGRST205" || error.code === "42P01") throw new ServiceError("Monitoring storage is not ready. Apply the Phase 3 schema in the SQL Editor.", 503);
    throw new ServiceError("Monitoring storage request failed. Retry shortly.", 503);
  }
  return {
    mode: "supabase",
    async list() {
      const { data, error } = await client.from("watched_tokens").select("mint,added_at,active,last_checked_at").eq("active", true).order("added_at").limit(WATCH_LIMIT);
      rejected(error);
      return (data ?? []).map(row => ({ mint: row.mint, addedAt: row.added_at, active: row.active, lastCheckedAt: row.last_checked_at }));
    },
    async add(mint) { const { error } = await client.rpc("add_watched_token", { p_mint: mint }); rejected(error); },
    history: mint => snapshotHistory(mint, signal),
    async alerts() {
      const { data, error } = await client.from("watch_alerts").select("id,mint,rule,headline,evidence,interpretation,previous_value,current_value,created_at").order("created_at", { ascending: false }).limit(50);
      rejected(error);
      return (data ?? []).map(row => ({ id: row.id, mint: row.mint, rule: row.rule, headline: row.headline, evidence: row.evidence,
        interpretation: row.interpretation, previous: row.previous_value, current: row.current_value, createdAt: row.created_at }));
    },
    async claimCheck() { const { data, error } = await client.rpc("claim_watch_check"); rejected(error); return data === true; },
    async commit(mint, report, previousAt, alerts, checkedAt) {
      const { error } = await client.rpc("commit_watch_check", {
        p_mint: mint, p_evidence: report, p_previous_at: previousAt, p_alerts: alerts, p_checked_at: checkedAt
      });
      rejected(error);
    }
  };
}
