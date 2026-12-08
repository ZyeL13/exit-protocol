import { withBudget } from "@/lib/budget";
import { errorResponse, json, readMint } from "@/lib/http";
import { chargeRequest, clientIp } from "@/lib/limits";
import { listWatch } from "@/lib/watch";
import { watchStore } from "@/lib/watch-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function GET(request: Request) {
  try {
    chargeRequest(clientIp(request));
    return await withBudget(async signal => json(await listWatch(watchStore(signal))));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    chargeRequest(clientIp(request));
    return await withBudget(async signal => {
      const mint = await readMint(request);
      const store = watchStore(signal);
      await store.add(mint);
      return json({ added: true, mint, mode: store.mode });
    });
  } catch (error) { return errorResponse(error); }
}
