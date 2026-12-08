import { errorResponse, json } from "@/lib/http";
import { clientIp } from "@/lib/limits";
import { runWatchCheck } from "@/lib/watch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function POST(request: Request) {
  try { return json(await runWatchCheck(clientIp(request))); }
  catch (error) { return errorResponse(error); }
}
