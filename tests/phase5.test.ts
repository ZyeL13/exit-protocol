// Bootstrap Next's Node runtime before any server route imports, as in the other lifecycle tests.
import { afterFixture } from "./after-fixture";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { POST as inspectPost } from "../app/api/inspect/route";
import { buildAssessment } from "../lib/analyzer";
import { withBudget } from "../lib/budget";
import { InspectionTimeoutError, ServiceError } from "../lib/errors";
import { cacheInspection, inspect } from "../lib/inspection";
import { getExitQuotes, USDC_MINT } from "../lib/jupiter";
import { chargeRequest, RateLimitError } from "../lib/limits";
import { compareSnapshots, snapshotPoint } from "../lib/monitor";
import type { InspectionReport } from "../lib/types";
import { watchStore } from "../lib/watch-store";
import { evidence, inspection } from "./fixtures";

const originalFetch = globalThis.fetch;
const keys = ["COINGECKO_API_KEY", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const originalEnv = keys.map(key => process.env[key]);
afterEach(() => {
  globalThis.fetch = originalFetch;
  keys.forEach((key, index) => {
    if (originalEnv[index] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[index];
  });
});

test("PHASE5: fixed-window reset, 2,000-IP capacity, existing-IP access, and expiry are bounded", () => {
  const now = Date.now();
  for (let i = 0; i < 10; i++) chargeRequest("phase5-window", 1, now);
  assert.throws(() => chargeRequest("phase5-window", 1, now + 59_999),
    error => error instanceof RateLimitError && error.retryAfter === 1);
  for (let i = 0; i < 10; i++) chargeRequest("phase5-window", 1, now + 60_000);
  assert.throws(() => chargeRequest("phase5-window", 1, now + 60_000), RateLimitError);
  const mapTime = now + 120_000;
  for (let i = 0; i < 2_000; i++) chargeRequest(`phase5-map-${i}`, 1, mapTime);
  assert.throws(() => chargeRequest("phase5-new-ip", 1, mapTime), RateLimitError);
  chargeRequest("phase5-map-0", 1, mapTime);
  chargeRequest("phase5-new-ip", 1, mapTime + 60_000);
});

test("PHASE5: eleven offline HTTP requests charge invalid bodies and return Retry-After on the eleventh", async t => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Offline limit test must not fetch."); });
  for (let i = 0; i < 11; i++) {
    const response = await inspectPost(new Request("http://test/api/inspect", {
      method: "POST", headers: { "x-vercel-forwarded-for": "phase5-http-limit" }, body: "not-json"
    }));
    assert.equal(response.status, i < 10 ? 400 : 429);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    if (i === 10) assert.equal(response.headers.get("Retry-After"), "60");
  }
});

test("PHASE5: cache replay preserves the whole report, skips writes, expires at 60s, and serves monitor coverage", async t => {
  process.env.COINGECKO_API_KEY = "dummy";
  process.env.SUPABASE_URL = "https://phase5-cache.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder";
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let reads = 0; let writes = 0;
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === "phase5-cache.invalid") {
      assert.equal(init?.method, "POST"); writes++;
      return new Response(null, { status: 201 });
    }
    reads++;
    return Response.json(url.pathname.endsWith("/pools") ? { data: [] }
      : { data: { attributes: { name: "Offline cache fixture", symbol: "CACHE", market_cap_usd: "32203538.88" } } });
  });
  const mint = "a".repeat(32);
  const lifecycle = afterFixture();
  const expiredLifecycle = afterFixture();
  try {
    const fresh = await lifecycle.run(() => withBudget(signal => inspect(mint, signal)));
    const cached = await withBudget(signal => inspect(mint, signal));
    assert.deepEqual(cached, { ...fresh, cache: { ...fresh.cache, hit: true }, snapshotStorage: {
      status: "skipped", reason: "60-second mint cache hit. No new snapshot was inserted."
    } });
    const monitor = await withBudget(signal => inspect(mint, signal, { monitor: true }));
    assert.deepEqual(monitor, cached);
    assert.equal(monitor.exitQuotes.length, 3);
    assert.equal(reads, 3); assert.equal(writes, 0); assert.equal(lifecycle.pendingTasks(), 1);
    now += 60_000;
    // A later HTTP request has a separate after() context; callbacks in one context share waitUntil.
    const expired = await expiredLifecycle.run(() => withBudget(signal => inspect(mint, signal)));
    assert.equal(expired.cache.hit, false); assert.equal(reads, 6);
    assert.equal(lifecycle.pendingTasks(), 1); assert.equal(expiredLifecycle.pendingTasks(), 1);
  } finally { await Promise.all([lifecycle.close(), expiredLifecycle.close()]); }
  assert.equal(writes, 2);
});

test("PHASE5: a committed monitor-only cache cannot replace a full three-size inspection", async t => {
  process.env.COINGECKO_API_KEY = "dummy";
  delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  t.mock.method(console, "error", () => {});
  const mint = "b".repeat(32);
  const monitor = inspection(evidence(120_000, "2026-12-08T12:00:00.000Z", mint));
  cacheInspection(monitor);
  assert.equal((await withBudget(signal => inspect(mint, signal, { monitor: true }))).cache.hit, true);
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0]) => {
    reads++;
    return Response.json(new URL(String(input)).pathname.endsWith("/pools") ? { data: [] } : { data: { attributes: {} } });
  });
  const full = await withBudget(signal => inspect(mint, signal));
  assert.equal(full.cache.hit, false); assert.equal(full.exitQuotes.length, 3); assert.equal(reads, 3);
});

test("PHASE5: parent deadline cancels a paced quote sequence and the queue accepts the next request", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0]) => {
    requests++;
    const url = new URL(String(input));
    return Response.json({ inputMint: url.searchParams.get("inputMint"), outputMint: USDC_MINT,
      inAmount: url.searchParams.get("amount"), outAmount: "999000000" });
  });
  await assert.rejects(withBudget(signal => getExitQuotes(evidence(), signal, [100, 1_000]), 30), InspectionTimeoutError);
  assert.equal(requests, 1, "the aborted pacing wait must not start a second fetch");
  now += 2_101;
  const [quote] = await getExitQuotes(evidence(), undefined, [1_000]);
  assert.equal(quote.status, "available"); assert.equal(requests, 2);
});

test("PHASE5: actual local store enforces two slots, exact 60s gate, two-point history and 50 retained alerts", async t => {
  delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Local store must not fetch."); });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const store = watchStore();
  assert.equal(store.mode, "local fallback");
  const mint = "c".repeat(32);
  await store.add(mint); await store.add(mint); await store.add("d".repeat(32));
  assert.equal((await store.list()).length, 2);
  await assert.rejects(store.add("e".repeat(32)), error => error instanceof ServiceError && error.status === 409);
  assert.equal(await store.claimCheck(), true);
  now += 59_999; assert.equal(await store.claimCheck(), false);
  now += 1; assert.equal(await store.claimCheck(), true);
  const start = Date.parse("2026-12-08T12:00:00.000Z");
  let previous = evidence(120_000, new Date(start).toISOString(), mint);
  await store.commit(mint, previous, null, [], previous.inspectedAt);
  const allIds: string[] = [];
  for (let i = 1; i <= 51; i++) {
    const current = evidence(previous.metrics.primaryLiquidityUsd! * 0.7, new Date(start + i * 60_000).toISOString(), mint);
    const alerts = compareSnapshots(snapshotPoint(previous), snapshotPoint(current)).alerts;
    allIds.push(...alerts.map(alert => alert.id));
    await store.commit(mint, current, previous.inspectedAt, alerts, current.inspectedAt);
    previous = current;
  }
  const retained = await store.alerts();
  assert.ok(allIds.length > 50); assert.equal(retained.length, 50);
  assert.equal(retained.some(alert => alert.id === allIds[0]), false);
  assert.ok(retained.some(alert => alert.id === allIds.at(-1)));
  assert.equal((await store.history(mint)).length, 2);
});

type Rendered = { home: string; dossier: string; quotes: string; assessment: string };
function render(report: InspectionReport): Rendered {
  const result = spawnSync(process.execPath, ["--import", "tsx", "tests/render-followup.tsx"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)), input: JSON.stringify(report), encoding: "utf8", timeout: 20_000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return JSON.parse(result.stdout) as Rendered;
}

test("PHASE5: token-total reserve is labelled as a provider field rather than a computed pool sum", () => {
  const report = inspection();
  report.token.totalReserveUsd = 1_250;
  report.assessment = buildAssessment(report, report.exitQuotes);
  const note = report.assessment.observations.find(item => item.includes("token-total reserve"));
  assert.ok(note, "identify the token-total field without inferring a pool sum");
  assert.match(note, /\$1,250/);
  assert.doesNotMatch(note, /both-sides sum/);
  const { dossier, assessment } = render(report);
  assert.match(dossier, /Token-total reserve \(provider\)/);
  assert.ok(assessment.includes(note));
});

test("PHASE5: status, quote health, evidence, limitations and next action remain distinct in all three verdicts", () => {
  for (const state of ["observe", "elevated", "insufficient"] as const) {
    const report = inspection(evidence(state === "elevated" ? 4_622.02 : 120_000));
    report.exitQuotes = [100, 1_000, 10_000].map(sellUsd => ({ ...report.exitQuotes[0], sellUsd }));
    if (state === "elevated") Object.assign(report.exitQuotes[1], { status: "unavailable", failureKind: "rate-limited",
      reason: "Controlled HTTP 429.", outputUsdc: null });
    if (state === "insufficient") { report.pools = []; report.metrics.poolCount = 0; report.metrics.primaryLiquidityUsd = null; }
    report.assessment = buildAssessment(report, report.exitQuotes);
    const { home, assessment } = render(report);
    assert.equal(report.assessment.status, state === "observe" ? "OBSERVE" : state === "elevated" ? "ELEVATED ATTENTION" : "INSUFFICIENT DATA");
    const summary = assessment.split("<details>")[0];
    assert.match(summary, /Status uses reserve, turnover and authority rules/);
    assert.match(summary, /Read QUOTE HEALTH for each exit size/);
    assert.ok(summary.indexOf(report.assessment.headline) < summary.indexOf("QUOTE HEALTH</h4>"));
    assert.ok(summary.indexOf("QUOTE HEALTH</h4>") < summary.indexOf("Evidence detected"));
    assert.match(summary, /Interpretation/);
    assert.ok(summary.includes(state === "elevated" ? "2 of 3 exit sizes quoted" : "All three exit sizes quoted"));
    if (state === "elevated") assert.match(summary, /Rate-limited: Controlled HTTP 429/);
    assert.match(assessment, /Assessment rules, observations &amp; limitations/);
    assert.match(assessment, /WATCH THIS MINT/);
    assert.deepEqual([...home.matchAll(/<section id="([^"]+)"/g)].map(match => match[1]), ["inspect", "stress-test", "assessment", "monitor", "alert"]);
  }
});
