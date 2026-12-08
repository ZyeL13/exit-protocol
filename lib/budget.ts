import { InspectionTimeoutError } from "@/lib/errors";

export const INSPECT_BUDGET_MS = 9_000;

/** Bounds awaited work: parsing, quote queues, reads, and synchronous watch commits. */
export async function withBudget<T>(work: (signal: AbortSignal) => Promise<T>, milliseconds = INSPECT_BUDGET_MS): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new InspectionTimeoutError());
    }, milliseconds);
  });
  try { return await Promise.race([work(controller.signal), deadline]); }
  finally { clearTimeout(timer!); controller.abort(); }
}

export function requestSignal(signal: AbortSignal | undefined, milliseconds: number): AbortSignal {
  const timeout = AbortSignal.timeout(milliseconds);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
