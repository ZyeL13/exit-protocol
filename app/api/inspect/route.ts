import { withBudget } from "@/lib/budget";
import { chargeRequest, clientIp } from "@/lib/limits";
import { errorResponse, json, readMint } from "@/lib/http";
import { inspect } from "@/lib/inspection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function POST(request: Request) {
  try {
    chargeRequest(clientIp(request));
    return await withBudget(async signal => json(await inspect(await readMint(request), signal)));
  } catch (error) { return errorResponse(error); }
}
