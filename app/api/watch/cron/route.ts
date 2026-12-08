import { errorResponse, json } from "@/lib/http";
import { clientIp } from "@/lib/limits";
import { runWatchCheck } from "@/lib/watch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

// Vercel Cron invokes GET. The visible/manual API remains POST /api/watch/check.
// This public adapter uses the same durable 60s gate, budget, and IP limits.
// No header is treated as authentication; no new secret is introduced.
export async function GET(request: Request) {
  try { return json(await runWatchCheck(clientIp(request))); }
  catch (error) { return errorResponse(error); }
}
