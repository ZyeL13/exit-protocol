import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { InspectionEvidence, SnapshotStorage } from "@/lib/types";
import { ConfigurationError, ServiceError } from "@/lib/errors";
import { tokenText } from "@/lib/input";

export function storageClient(signal?: AbortSignal) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new ConfigurationError("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing");
  try {
    return createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      // A hidden AbortSignal.timeout() causes postgrest-js to retry TimeoutError
      // because its own request.signal cannot see that abort. Use the overall
      // budget's AbortError instead; no independent storage timeout/retry loop.
      global: { fetch: (input, init) => fetch(input, { ...init, signal: signal ?? init?.signal }) }
    });
  } catch { throw new ConfigurationError("Invalid storage configuration"); }
}

export function snapshotRow(report: InspectionEvidence) {
  const safe = { ...report, token: { ...report.token, name: tokenText(report.token.name), symbol: tokenText(report.token.symbol) } };
  return {
    token_address: safe.token.address, token_name: safe.token.name, token_symbol: safe.token.symbol,
    primary_liquidity_usd: safe.metrics.primaryLiquidityUsd, primary_volume_24h_usd: safe.metrics.primaryVolume24hUsd,
    pool_count: safe.metrics.poolCount, assessment_status: safe.assessment.status, evidence: safe, inspected_at: safe.inspectedAt
  };
}

// Explicit local watch fallback keeps at most two points for each of 64 mints.
const local = globalThis as typeof globalThis & { exitHistory?: Map<string, InspectionEvidence[]> };
const history = local.exitHistory ??= new Map<string, InspectionEvidence[]>();
export function rememberSnapshot(report: InspectionEvidence) {
  const rows = history.get(report.token.address) ?? [];
  if (rows.some(row => row.inspectedAt === report.inspectedAt)) return;
  if (history.size >= 64 && !history.has(report.token.address)) history.delete(history.keys().next().value!);
  history.set(report.token.address, [report, ...rows].sort((a, b) => b.inspectedAt.localeCompare(a.inspectedAt)).slice(0, 2));
}
export const localHistory = (mint: string) => history.get(mint) ?? [];

export async function storeSnapshot(report: InspectionEvidence, signal?: AbortSignal): Promise<SnapshotStorage> {
  rememberSnapshot(report);
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("[configuration] Snapshot storage requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
    return { status: "skipped", reason: "Service configuration error. Snapshot storage is unavailable." };
  }
  try {
    // This module is imported only by the server inspect route. Never expose
    // this client or use NEXT_PUBLIC_ variables for service-role access.
    const { error, status } = await storageClient(signal).schema("public").from("token_snapshots").insert(snapshotRow(report));
    if (error) {
      // Only known status/code metadata is safe to return. Error messages and
      // request objects can contain authorization headers or echoed keys.
      const code = typeof error.code === "string" && /^[A-Z0-9_]{1,20}$/.test(error.code) ? `; code ${error.code}` : "";
      const reason = status === 401 ? "credentials rejected"
        : status === 403 || error.code === "42501" ? "permission denied or row-level security rejected the insert"
          : status >= 500 ? "storage service unavailable"
            : status === 0 ? "network request failed or timed out" : "insert rejected by storage";
      return { status: "failed", reason: `Snapshot storage failed: ${reason} (HTTP ${status}${code}).` };
    }
    return { status: "stored", reason: "One inspection snapshot stored in public.token_snapshots." };
  } catch {
    return { status: "failed", reason: "Snapshot storage failed: service configuration error, network failure, or request timeout." };
  }
}

export async function snapshotHistory(mint: string, signal?: AbortSignal): Promise<InspectionEvidence[]> {
  const { data, error } = await storageClient(signal).from("token_snapshots").select("evidence")
    .eq("token_address", mint).order("inspected_at", { ascending: false }).limit(2);
  if (error) throw new ServiceError("Snapshot history could not be read. Retry shortly.", 503);
  return (data ?? []).map(row => row.evidence as InspectionEvidence).filter(row => row?.token && row?.metrics && row?.assessment);
}
