import { NextRequest, NextResponse } from "next/server";
import { inspectToken, MARKET_SOURCE } from "@/lib/coingecko";
import { buildAssessment } from "@/lib/analyzer";
import { getExitQuotes } from "@/lib/jupiter";
import { storeSnapshot } from "@/lib/supabase";
import type { InspectionEvidence, InspectionReport } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const address = typeof body?.address === "string" ? body.address.trim() : "";
    // Solana base58 mint addresses are generally 32-44 characters.
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
      return NextResponse.json({ error: "Address format is invalid. Enter a Solana base58 mint address." }, { status: 400 });
    }
    const raw = await inspectToken(address);
    const exitQuotes = await getExitQuotes(raw);
    const evidence: InspectionEvidence = {
      ...raw,
      exitQuotes,
      assessment: buildAssessment(raw, exitQuotes),
      inspectedAt: new Date().toISOString(),
      source: `${MARKET_SOURCE} + Jupiter Swap API v2 (read-only quotes)`
    };
    const report: InspectionReport = { ...evidence, snapshotStorage: await storeSnapshot(evidence) };
    return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown inspection error";
    const status = message.includes("not found") ? 404 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
