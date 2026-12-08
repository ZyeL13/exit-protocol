import { publicError, ServiceError } from "@/lib/errors";
import { RateLimitError } from "@/lib/limits";
import { validMint } from "@/lib/input";

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store", ...headers }
});

export function errorResponse(error: unknown): Response {
  const result = publicError(error);
  return json({ error: result.error }, result.status, error instanceof RateLimitError ? { "Retry-After": String(error.retryAfter) } : {});
}

export async function readMint(request: Request): Promise<string> {
  let body: unknown;
  try { body = await request.json(); }
  catch { throw new ServiceError("Request body must be valid JSON.", 400); }
  const address = body && typeof body === "object" && "address" in body && typeof body.address === "string" ? body.address.trim() : "";
  if (!validMint(address)) throw new ServiceError("Address format is invalid. Enter a Solana base58 mint address.", 400);
  return address;
}
