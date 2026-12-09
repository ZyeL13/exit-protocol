import type { Assessment, InspectionReport } from "@/lib/types";

export type InterpretInput = {
  address: string;
  inspectedAt: string;
  status: Assessment["status"];
  primaryReserveUsd: number | null;
  marketCapUsd: number | null;
  quotes: { sizeUsd: number; outputUsdc: number | null; differencePct: number | null; available: boolean }[];
  evidence: string[];
  interpretation: string;
};

export type InterpretResult = { text: string; source: "ai" | "deterministic" };

export function interpretationInput(report: InspectionReport): InterpretInput {
  return {
    address: report.token.address, inspectedAt: report.inspectedAt, status: report.assessment.status,
    primaryReserveUsd: report.metrics.primaryLiquidityUsd,
    marketCapUsd: report.token.marketCapUsd,
    quotes: report.exitQuotes.map(quote => ({
      sizeUsd: quote.sellUsd, outputUsdc: quote.outputUsdc, differencePct: quote.priceImpactVsSpotPct,
      available: quote.status === "available"
    })),
    evidence: report.assessment.evidenceDetected, interpretation: report.assessment.interpretation
  };
}

/** A failed lazy request leaves the already-rendered deterministic report usable. */
export async function requestInterpretation(input: InterpretInput, signal: AbortSignal): Promise<InterpretResult> {
  const fallback: InterpretResult = { text: input.interpretation, source: "deterministic" };
  try {
    const response = await fetch("/api/interpret", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal
    });
    if (!response.ok) return fallback;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("source" in data) || !("text" in data)
      || (data.source !== "ai" && data.source !== "deterministic")
      || typeof data.text !== "string" || !data.text.trim() || data.text.length > 4_000) return fallback;
    return { text: data.text, source: data.source };
  } catch { return fallback; }
}
