import "server-only";
import { ServiceError } from "@/lib/errors";

export const CACHE_MS = 60_000;
const MAX_REQUESTS = 10;
const MAX_IPS = 2_000;
type State = { windows: Map<string, { start: number; count: number }>; coldBusy: boolean };
const globalState = globalThis as typeof globalThis & { exitLimits?: State };
const state = globalState.exitLimits ??= { windows: new Map(), coldBusy: false };

export class RateLimitError extends ServiceError {
  constructor(readonly retryAfter = 60) { super("Request limit reached. Retry shortly.", 429); }
}

export function clientIp(request: Request): string {
  // Vercel overwrites this header. The generic forwarded header is only for
  // local/reverse-proxy use; enforce trusted forwarding at other deployments.
  return (request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? "local")
    .split(",")[0].trim().slice(0, 128);
}

export function chargeRequest(ip: string, cost = 1, now = Date.now()): void {
  for (const [key, value] of state.windows) if (now - value.start >= CACHE_MS) state.windows.delete(key);
  const window = state.windows.get(ip) ?? { start: now, count: 0 };
  if (window.count + cost > MAX_REQUESTS) throw new RateLimitError(Math.max(1, Math.ceil((window.start + CACHE_MS - now) / 1_000)));
  if (!state.windows.has(ip) && state.windows.size >= MAX_IPS) throw new RateLimitError();
  window.count += cost;
  state.windows.set(ip, window);
}

/** One cold inspection/check at a time avoids building an unbounded quote queue. */
export function acquireColdSlot(signal?: AbortSignal): () => void {
  signal?.throwIfAborted();
  if (state.coldBusy) throw new ServiceError("Inspection service is busy. Retry shortly.", 429);
  state.coldBusy = true;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    state.coldBusy = false;
    signal?.removeEventListener("abort", release);
  };
  signal?.addEventListener("abort", release, { once: true });
  return release;
}
