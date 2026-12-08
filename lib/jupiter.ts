import "server-only";
import { setTimeout as delay } from "node:timers/promises";
import type { ExitQuote, InspectionData } from "@/lib/types";
import { requestSignal } from "@/lib/budget";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const ORDER_URL = "https://api.jup.ag/swap/v2/order";
const SOURCE = "Jupiter Swap API v2 /order (quote only)" as const;
const SELL_SIZES = [100, 1_000, 10_000];
const U64_MAX = BigInt("18446744073709551615");

// Current docs: https://developers.jup.ag/docs/swap (checked 2026-12-08).
// Keyless /order is limited to 0.5 RPS. Share one queue across inspections in
// this server process, with a small margin; a multi-instance deployment would
// need a shared limiter. Rejections never poison later sizes or inspections.
let queue: Promise<void> = Promise.resolve();
let nextRequestAt = 0;

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function decimalFraction(value: number): { numerator: bigint; denominator: bigint } {
  const [mantissa, exponentText] = value.toString().toLowerCase().split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const scale = fraction.length - Number(exponentText ?? 0);
  const coefficient = BigInt(whole + fraction);
  const ten = BigInt(10);
  return scale >= 0
    ? { numerator: coefficient, denominator: ten ** BigInt(scale) }
    : { numerator: coefficient * ten ** BigInt(-scale), denominator: BigInt(1) };
}

/** Exact integer arithmetic avoids unsafe Number multiplication at high decimals. */
export function sellAmountInBaseUnits(sellUsd: number, spotPriceUsd: number, decimals: number): string {
  if (!Number.isSafeInteger(sellUsd) || sellUsd <= 0) throw new Error("Sell size must be a positive whole dollar amount.");
  if (!Number.isFinite(spotPriceUsd) || spotPriceUsd <= 0) throw new Error("CoinGecko spot price is missing or non-positive.");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw new Error("Token decimals are unavailable or invalid.");
  const price = decimalFraction(spotPriceUsd);
  const amount = BigInt(sellUsd) * price.denominator * (BigInt(10) ** BigInt(decimals)) / price.numerator;
  if (amount <= BigInt(0)) throw new Error("Sell size rounds below one token base unit.");
  if (amount > U64_MAX) throw new Error("Sell amount exceeds Solana's unsigned 64-bit token amount limit.");
  return amount.toString();
}

async function quoteOnly(inputMint: string, amount: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const task = queue.then(async () => {
    signal?.throwIfAborted();
    const wait = nextRequestAt - Date.now();
    if (wait > 0) await delay(wait, undefined, { signal });
    signal?.throwIfAborted();
    nextRequestAt = Date.now() + 2_100;
    const params = new URLSearchParams({ inputMint, outputMint: USDC_MINT, amount });
    let response: Response;
    try {
      // No taker: the verified v2 response has transaction:null. This module
      // only issues this GET; it has no wallet, signing, or execution path.
      response = await fetch(`${ORDER_URL}?${params}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: requestSignal(signal, 3_000)
      });
    } catch {
      throw new Error("Jupiter quote request timed out or could not reach the service.");
    }
    if (!response.ok) {
      const reason = response.status === 429 ? "keyless rate limit reached; retry later"
        : response.status === 400 || response.status === 404 ? "no route or invalid quote request"
          : "quote service rejected the request";
      throw new Error(`Jupiter HTTP ${response.status}: ${reason}.`);
    }
    try {
      return record(await response.json());
    } catch {
      throw new Error("Jupiter returned an invalid JSON quote response.");
    }
  });
  queue = task.then(() => undefined, () => undefined);
  return task;
}

function context(sellUsd: number, reserve: number | null): string {
  return reserve !== null && reserve > 0
    ? `CoinGecko reports $${reserve.toLocaleString("en-US", { maximumFractionDigits: 2 })} in primary-pool total reserve; this $${sellUsd.toLocaleString("en-US")} exit is ${(sellUsd / reserve * 100).toFixed(4)}% of that both-sides figure.`
    : "CoinGecko primary-pool reserve context is N/A.";
}

/** Pool context is attached after market reads finish; it never gates a quote request. */
export function withReserveContext(quote: ExitQuote, reserve: number | null): ExitQuote {
  const comparison = quote.status === "available"
    ? `${context(quote.sellUsd, reserve)} Jupiter quotes ${quote.outputUsdc!.toFixed(6)} USDC, ${Math.abs(quote.priceImpactVsSpotPct!).toFixed(3)}% ${quote.priceImpactVsSpotPct! >= 0 ? "below" : "above"} the rounded input's $${quote.spotValueUsd!.toFixed(6)} value at CoinGecko spot. Total reserve cannot predict this routed output.`
    : `${context(quote.sellUsd, reserve)} Jupiter quote unavailable: ${quote.reason} Reserve context cannot substitute for a quote.`;
  return { ...quote, primaryReserveUsd: reserve, sellToReservePct: reserve !== null && reserve > 0 ? quote.sellUsd / reserve * 100 : null, comparison };
}

type QuoteData = Pick<InspectionData, "token"> & { metrics?: Pick<InspectionData["metrics"], "primaryLiquidityUsd"> };
export async function getExitQuotes(data: QuoteData, signal?: AbortSignal, sizes: readonly number[] = SELL_SIZES): Promise<ExitQuote[]> {
  const { address, priceUsd, decimals } = data.token;
  const reserve = data.metrics?.primaryLiquidityUsd ?? null;
  const quotes: ExitQuote[] = [];
  for (const sellUsd of sizes) {
    signal?.throwIfAborted();
    const base: ExitQuote = {
      sellUsd, source: SOURCE, status: "unavailable", reason: null,
      inputAmountRaw: null, inputTokenAmount: null, spotValueUsd: null,
      outputUsdc: null, executionPriceUsd: null, priceImpactVsSpotPct: null,
      router: null, routeLabels: [], feeBps: null, feeMint: null, quotedAt: null,
      primaryReserveUsd: reserve,
      sellToReservePct: reserve !== null && reserve > 0 ? sellUsd / reserve * 100 : null,
      comparison: context(sellUsd, reserve)
    };
    try {
      if (priceUsd === null || priceUsd <= 0) throw new Error("CoinGecko spot price is missing or non-positive; no quote was requested.");
      if (decimals === null) throw new Error("Token decimals are N/A in both CoinGecko token and /info responses; no quote was requested.");
      if (address === USDC_MINT) throw new Error("Input is already USDC; a same-mint exit route is not applicable.");
      base.inputAmountRaw = sellAmountInBaseUnits(sellUsd, priceUsd, decimals);
      base.inputTokenAmount = Number(base.inputAmountRaw) / 10 ** decimals;
      base.spotValueUsd = base.inputTokenAmount * priceUsd;
      const result = await quoteOnly(address, base.inputAmountRaw, signal);
      if (result.error || result.errorCode !== undefined) {
        throw new Error("Jupiter reported a quote or route error; no usable exit quote was returned.");
      }
      if (result.inputMint !== address || result.outputMint !== USDC_MINT || result.inAmount !== base.inputAmountRaw) {
        throw new Error("Jupiter quote did not match the requested input mint, USDC output, or exact base-unit amount.");
      }
      if (typeof result.outAmount !== "string" || !/^\d+$/.test(result.outAmount)
        || BigInt(result.outAmount) <= BigInt(0) || BigInt(result.outAmount) > U64_MAX) {
        throw new Error("Jupiter returned no positive USDC output amount; route unavailable.");
      }
      const outputUsdc = Number(result.outAmount) / 1_000_000;
      const executionPriceUsd = outputUsdc / base.inputTokenAmount;
      const impact = (priceUsd - executionPriceUsd) / priceUsd * 100;
      const routeLabels = Array.isArray(result.routePlan)
        ? [...new Set(result.routePlan.flatMap((leg: unknown) => {
          const label = record(record(leg).swapInfo).label;
          return typeof label === "string" && label ? [label] : [];
        }))] : [];
      quotes.push({
        ...base, status: "available", outputUsdc, executionPriceUsd,
        priceImpactVsSpotPct: impact, routeLabels,
        router: typeof result.router === "string" ? result.router : null,
        feeBps: typeof result.feeBps === "number" && Number.isFinite(result.feeBps) ? result.feeBps : null,
        feeMint: typeof result.feeMint === "string" ? result.feeMint : null,
        quotedAt: new Date().toISOString()
      });
    } catch (error) {
      signal?.throwIfAborted();
      const reason = error instanceof Error ? error.message : "Jupiter quote is unavailable.";
      quotes.push({ ...base, reason });
    }
  }
  return quotes.map(quote => withReserveContext(quote, reserve));
}
