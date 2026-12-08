import type { AuthorityEvidence, TokenInfoEvidence } from "@/lib/types";
import { validMint, tokenText } from "@/lib/input";

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function numeric(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function tokenDecimals(value: unknown): number | null {
  const n = numeric(value);
  // SPL mint decimals are a u8. Do not substitute a guessed 6 or 9.
  return n !== null && Number.isInteger(n) && n <= 255 ? n : null;
}

function authority(value: unknown): AuthorityEvidence {
  // Real /info responses use "no" for revoked authorities, not null.
  // Null/missing/"unknown" must stay unknown; an actual public key is live.
  if (value === false || value === "no" || value === "revoked") return { state: "revoked", address: null };
  if (value === "11111111111111111111111111111111" || value === "1nc1nerator11111111111111111111111111111111") {
    return { state: "revoked", address: null };
  }
  if (value === true || value === "yes") return { state: "live", address: null };
  if (typeof value === "string" && validMint(value)) {
    return { state: "live", address: value };
  }
  return { state: "unknown", address: null };
}

export function parseTokenInfo(
  response: unknown,
  source: string,
  endpoint: string,
  unavailableReason?: string
): TokenInfoEvidence {
  const raw = record(record(record(response).data).attributes);
  for (const field of ["name", "symbol"]) if (typeof raw[field] === "string") raw[field] = tokenText(raw[field]);
  const available = Object.keys(raw).length > 0;
  const holders = record(raw.holders);
  const count = numeric(holders.count);
  const top10 = numeric(record(holders.distribution_percentage).top_10);
  const score = numeric(raw.gt_score);
  const info: TokenInfoEvidence = {
    source,
    endpoint,
    fetchedAt: new Date().toISOString(),
    available,
    holderCount: count !== null && Number.isInteger(count) ? count : null,
    top10HolderSharePct: top10 !== null && top10 <= 100 ? top10 : null,
    holdersUpdatedAt: typeof holders.last_updated === "string" ? holders.last_updated : null,
    mintAuthority: authority(raw.mint_authority),
    freezeAuthority: authority(raw.freeze_authority),
    gtScore: score !== null && score <= 100 ? score : null,
    honeypot: raw.is_honeypot === true || raw.is_honeypot === "yes" ? true
      : raw.is_honeypot === false || raw.is_honeypot === "no" ? false : null,
    limitations: [],
    providerAttributes: available ? raw : null
  };
  if (!available) info.limitations.push(`${source} unavailable: ${unavailableReason ?? "no token attributes returned"}.`);
  if (info.holderCount === null) info.limitations.push(`${source}: holder count is N/A; the provider did not return a usable count.`);
  if (info.top10HolderSharePct === null) info.limitations.push(`${source}: top-10 holder share is N/A; concentration cannot be calculated.`);
  if (info.mintAuthority.state === "unknown") info.limitations.push(`${source}: mint authority is N/A; its state is missing or unknown.`);
  if (info.freezeAuthority.state === "unknown") info.limitations.push(`${source}: freeze authority is N/A; its state is missing or unknown.`);
  if (info.gtScore === null) info.limitations.push(`${source}: GT Score is N/A; no provider score was returned.`);
  if (info.honeypot === null) info.limitations.push(`${source}: honeypot flag is N/A; missing or "unknown" does not mean false or safe.`);
  return info;
}
