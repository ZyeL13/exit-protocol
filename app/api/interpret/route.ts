import { errorResponse, json } from "@/lib/http";
import { interpret, readInterpretInput } from "@/lib/interpret";
import { chargeRequest, clientIp } from "@/lib/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function POST(request: Request) {
  try {
    chargeRequest(clientIp(request), 1);
    return json(await interpret(await readInterpretInput(request)));
  } catch (error) { return errorResponse(error); }
}
