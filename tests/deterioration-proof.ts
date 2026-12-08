/** Coordinator-only controlled proof. Never queries or alters real market data.
 * Default: actual volatile local store. --supabase: actual RPC persistence, using
 * credentials ONLY from process env. Requires one free shared watchlist slot.
 */
import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { buildAssessment } from "../lib/analyzer";
import { withBudget } from "../lib/budget";
import { checkWatch, listWatch } from "../lib/watch";
import { watchStore } from "../lib/watch-store";
import { evidence, inspection } from "./fixtures";
import type { CheckResult } from "../lib/types";

const mint = "E".repeat(32); // Clearly labelled controlled fixture, not a live mint claim.
const remote = process.argv.includes("--supabase");
const output = new URL("../logs/phase3-deterioration-proof.json", import.meta.url);
const receipts: { label: string; wallMs: number; result: CheckResult }[] = [];

async function main() {
  const store = watchStore();
  if ((store.mode === "supabase") !== remote) throw new Error("For a local proof unset both storage credentials and use NODE_ENV=test; for remote persistence pass --supabase with credentials in env.");
  const existing = await store.list();
  if (existing.length && (existing.length !== 1 || existing[0].mint !== mint)) throw new Error("Controlled proof requires an isolated watchlist containing only the fixture mint, or an empty watchlist. Use the local fallback to avoid changing live history.");
  if ((await store.history(mint)).length) throw new Error("Fixture already has history. Use a fresh local process or remove only the labelled fixture rows before re-running the Supabase proof.");
  await store.add(mint);
  async function observe(label: string, reserve: number, unavailable: boolean) {
    const point = evidence(reserve, new Date().toISOString(), mint);
    point.token.name = "CONTROLLED DETERIORATION FIXTURE";
    point.token.symbol = "FIXTURE";
    if (unavailable) {
      point.exitQuotes[0].status = "unavailable"; point.exitQuotes[0].failureKind = "no-route";
      point.exitQuotes[0].reason = "Controlled fixture route loss (not a real Jupiter response)";
      point.assessment = buildAssessment(point, point.exitQuotes);
    }
    const started = performance.now();
    const result = await withBudget(signal => checkWatch(watchStore(signal), signal, async () => inspection(point)));
    receipts.push({ label, wallMs: performance.now() - started, result });
    if (result.cached || result.results[0]?.outcome === "failed") throw new Error("Proof check was throttled or failed; see the saved receipt.");
    console.log(`${label}: ${reserve} reserve · ${point.assessment.status} · ${result.results[0].comparison?.alerts.length} alerts`);
    return result;
  }
  const baseline = await observe("1 · baseline", 12_000, false);
  if (baseline.results[0].comparison?.alerts.length !== 0) throw new Error("Baseline emitted an alert");
  console.log("Waiting 61s for the actual shared check gate. No clock bypass is used.");
  await delay(61_000);
  const changed = await observe("2 · deterioration", 8_000, true);
  const comparison = changed.results[0].comparison!;
  if (comparison.previous?.primaryReserveUsd !== 12_000 || comparison.current.primaryReserveUsd !== 8_000
    || comparison.alerts.map(alert => alert.rule).join(",") !== "RESERVE_DROP,STATUS_ELEVATED,QUOTE_UNAVAILABLE") throw new Error("Deterioration did not persist the expected three rules and comparison");
  await delay(61_000);
  const unchanged = await observe("3 · unchanged control", 8_000, true);
  if (unchanged.results[0].comparison?.alerts.length !== 0) throw new Error("Unchanged conditions emitted an alert");
  const listing = await withBudget(signal => listWatch(watchStore(signal)));
  if (listing.alerts.length !== 3) throw new Error("Expected exactly three persisted alert rows");
  await writeFile(output, JSON.stringify({ kind: "CONTROLLED FIXTURE · NOT LIVE MARKET DATA", mode: store.mode,
    result: "PASS", reserveChangePct: comparison.reserveChangePct, receipts, listing,
    note: "The third unchanged observation becomes the current watchlist point; the alert rows retain the complete deterioration pair." }, null, 2) + "\n");
  console.log("PASS · logs/phase3-deterioration-proof.json");
}

main().catch(async () => {
  await writeFile(output, JSON.stringify({ result: "FAIL", kind: "CONTROLLED FIXTURE", receipts,
    reason: "Controlled proof failed. Verify env mode, an isolated empty watchlist, schema application and check gate. No credentials are logged." }, null, 2) + "\n");
  console.error("Controlled proof failed; see logs/phase3-deterioration-proof.json. No live claim is made.");
  process.exitCode = 1;
});
