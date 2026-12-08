import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { InspectionEvidence, SnapshotStorage } from "@/lib/types";

export async function storeSnapshot(report: InspectionEvidence): Promise<SnapshotStorage> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const missing = [!url && "SUPABASE_URL", !key && "SUPABASE_SERVICE_ROLE_KEY"].filter(Boolean);
  if (missing.length) return { status: "skipped", reason: `Snapshot storage skipped: ${missing.join(" and ")} not configured.` };
  try {
    // This module is imported only by the server inspect route. Never expose
    // this client or use NEXT_PUBLIC_ variables for service-role access.
    const client = createClient(url!, key!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(5_000) }) }
    });
    const { error, status } = await client.schema("public").from("token_snapshots").insert({
      token_address: report.token.address,
      token_name: report.token.name,
      token_symbol: report.token.symbol,
      primary_liquidity_usd: report.metrics.primaryLiquidityUsd,
      primary_volume_24h_usd: report.metrics.primaryVolume24hUsd,
      pool_count: report.metrics.poolCount,
      assessment_status: report.assessment.status,
      evidence: report,
      inspected_at: report.inspectedAt
    });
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
    return { status: "failed", reason: "Snapshot storage failed: invalid Supabase configuration, network failure, or request timeout." };
  }
}
