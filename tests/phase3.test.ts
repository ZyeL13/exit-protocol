import { afterFixture } from "./after-fixture";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { POST as inspectPost } from "../app/api/inspect/route";
import { GET as watchGet, POST as watchPost } from "../app/api/watch/route";
import { buildAssessment } from "../lib/analyzer";
import { withBudget } from "../lib/budget";
import { ConfigurationError, InspectionTimeoutError, NotFoundError, publicError, ServiceError } from "../lib/errors";
import { inspect } from "../lib/inspection";
import { acquireColdSlot, chargeRequest } from "../lib/limits";
import { compareSnapshots, snapshotPoint } from "../lib/monitor";
import { spotDifference } from "../lib/presentation";
import { snapshotRow } from "../lib/supabase";
import { parseTokenInfo } from "../lib/token-info";
import { checkWatch, listWatch } from "../lib/watch";
import { watchStore } from "../lib/watch-store";
import { evidence, FIXTURE_MINT, inspection, memoryWatch } from "./fixtures";

const originalFetch = globalThis.fetch;
const keys = ["COINGECKO_API_KEY", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const env = keys.map(key => process.env[key]);
afterEach(() => {
  globalThis.fetch = originalFetch;
  keys.forEach((key, i) => { if (env[i] === undefined) delete process.env[key]; else process.env[key] = env[i]; });
});

test("H1: ten request units per IP, independent IP windows, check costs two, window resets", () => {
  const clock = Date.now();
  for (let i = 0; i < 10; i++) chargeRequest("unit-limit-a", 1, clock);
  assert.throws(() => chargeRequest("unit-limit-a", 1, clock), error => error instanceof ServiceError && error.status === 429);
  chargeRequest("unit-limit-b", 2, clock);
  chargeRequest("unit-limit-b", 8, clock);
  assert.throws(() => chargeRequest("unit-limit-b", 2, clock), /limit/);
  chargeRequest("unit-limit-a", 1, clock + 60_001);
});

test("H1: one cold request guard rejects concurrency and releases cleanly", () => {
  const release = acquireColdSlot();
  assert.throws(acquireColdSlot, /busy/); release();
  acquireColdSlot()();
});

test("L3: malformed/non-JSON and invalid mint bodies return 400 without upstream requests", async () => {
  globalThis.fetch = async () => { throw new Error("must not fetch"); };
  for (const body of ["this is not JSON", "null", '{"address":"../bad"}']) {
    const response = await inspectPost(new Request("http://test/api/inspect", { method: "POST", headers: { "x-forwarded-for": "body-tests" }, body }));
    assert.equal(response.status, 400);
    assert.doesNotMatch(JSON.stringify(await response.json()), /SUPABASE|COINGECKO|SyntaxError/);
  }
});

test("H1: a 60s mint cache hit skips all provider requests and the second snapshot insert", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  process.env.SUPABASE_URL = "https://cache-test.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder";
  const mint = "C".repeat(32);
  let inserts = 0; let marketReads = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "cache-test.invalid") { assert.equal(init?.method, "POST"); inserts++; return new Response(null, { status: 201 }); }
    marketReads++;
    if (url.pathname.endsWith("/info")) return Response.json({ data: { attributes: { mint_authority: "no" } } });
    if (url.pathname.endsWith("/pools")) return Response.json({ data: [] });
    return Response.json({ data: { attributes: { name: "N".repeat(150), symbol: "S".repeat(150) } } });
  };
  const lifecycle = afterFixture();
  const first = await lifecycle.run(() => withBudget(signal => inspect(mint, signal)));
  const second = await withBudget(signal => inspect(mint, signal));
  assert.equal(first.cache.hit, false); assert.equal(second.cache.hit, true);
  assert.equal(first.inspectedAt, second.inspectedAt);
  assert.equal(first.snapshotStorage.status, "queued");
  assert.equal(second.snapshotStorage.status, "skipped");
  assert.equal(inserts, 0, "neither inspect starts a storage request before response close");
  assert.equal(lifecycle.pendingTasks(), 1, "cache replay must not queue another write");
  await lifecycle.close();
  assert.equal(inserts, 1); assert.equal(marketReads, 3);
  assert.equal(first.token.name.length, 100); assert.equal(first.token.symbol.length, 100);
});

test("H2: the shared deadline aborts hanging work and returns a typed timed-out retry error", async () => {
  let aborted = false;
  const started = Date.now();
  await assert.rejects(withBudget(signal => new Promise<void>(() => { signal.addEventListener("abort", () => { aborted = true; }); }), 30), InspectionTimeoutError);
  assert.ok(Date.now() - started < 500);
  assert.equal(aborted, true);
  assert.match(publicError(new InspectionTimeoutError()).error, /timed out, retry/);
});

test("H2: inspect route handles a stalled upstream as JSON within the nine-second budget", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  globalThis.fetch = async (_input, init) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
  });
  const started = performance.now();
  const response = await inspectPost(new Request("http://test/api/inspect", { method: "POST", headers: { "x-forwarded-for": "timeout-test" }, body: JSON.stringify({ address: "D".repeat(32) }) }));
  const elapsed = performance.now() - started;
  assert.equal(response.status, 408);
  assert.match((await response.json()).error, /timed out, retry/);
  assert.ok(elapsed >= 7_900 && elapsed < 9_700, `elapsed ${elapsed}ms`);
  console.log(`Mock stalled-upstream wall time: ${elapsed.toFixed(1)}ms; JSON 408 before 10s.`);
});

test("M4: missing reserve with non-null volume is always INSUFFICIENT DATA", () => {
  const raw = evidence(); raw.metrics.primaryLiquidityUsd = null;
  assert.notEqual(raw.metrics.primaryVolume24hUsd, null);
  assert.equal(buildAssessment(raw).status, "INSUFFICIENT DATA");
});

test("L1: System Program and incinerator authority never read live; unknown stays unknown", () => {
  for (const address of ["11111111111111111111111111111111", "1nc1nerator11111111111111111111111111111111"]) {
    const info = parseTokenInfo({ data: { attributes: { mint_authority: address, freeze_authority: address } } }, "fixture", "/info");
    assert.equal(info.mintAuthority.state, "revoked"); assert.equal(info.freezeAuthority.state, "revoked");
  }
  assert.equal(parseTokenInfo({}, "fixture", "/info").mintAuthority.state, "unknown");
});

test("M5/L2: typed errors control status; arbitrary text and configuration names are never reflected", () => {
  assert.equal(publicError(new NotFoundError()).status, 404);
  assert.equal(publicError(new Error("internal file not found")).status, 502);
  assert.deepEqual(publicError(new ConfigurationError("COINGECKO_API_KEY missing")), { error: "Service configuration error", status: 503 });
});

test("L4/M3: stored text is bounded and spot differences are absolute above/below labels", () => {
  const raw = evidence(); raw.token.name = "N".repeat(1_000); raw.token.symbol = "S".repeat(1_000);
  const row = snapshotRow(raw);
  assert.equal(row.token_name.length, 100); assert.equal(row.evidence.token.symbol.length, 100);
  assert.equal(spotDifference(-0.8), "0.8000% above spot");
  assert.equal(spotDifference(0.8), "0.8000% below spot");
  assert.equal(spotDifference(null), "N/A");
});

test("reserve rule uses ≥25% on the SAME pool, rejects missing/zero baseline and pool switches", () => {
  const previous = snapshotPoint(evidence());
  const current = snapshotPoint(evidence(90_000, "2026-12-08T12:02:00.000Z"));
  assert.deepEqual(compareSnapshots(previous, current).alerts.map(row => row.rule), ["RESERVE_DROP"]);
  assert.equal(compareSnapshots(previous, { ...current, primaryReserveUsd: 90_001 }).alerts.length, 0);
  assert.equal(compareSnapshots({ ...previous, primaryReserveUsd: 0 }, current).reserveChangePct, null);
  assert.equal(compareSnapshots({ ...previous, primaryReserveUsd: null }, current).alerts.length, 0);
  assert.equal(compareSnapshots(previous, { ...current, primaryPool: "other", poolAddresses: ["fixture-pool", "other"] }).alerts.length, 0);
});

test("all transition rules store evidence, previous/current points, and stable replay identities", () => {
  const previous = snapshotPoint(evidence());
  const after = evidence(8_000, "2026-12-08T12:02:00.000Z"); after.pools = [];
  after.exitQuotes[0].status = "unavailable"; after.exitQuotes[0].reason = "fixture route unavailable";
  after.exitQuotes[0].failureKind = "no-route"; after.assessment = buildAssessment(after, after.exitQuotes);
  const current = snapshotPoint(after);
  const result = compareSnapshots(previous, current);
  assert.deepEqual(result.alerts.map(row => row.rule).sort(), ["STATUS_ELEVATED", "PRIMARY_POOL_DISAPPEARED", "QUOTE_UNAVAILABLE"].sort());
  assert.ok(result.alerts.every(row => row.evidence.length >= 2 && row.interpretation && row.previous.primaryReserveUsd === 120_000 && row.current.primaryReserveUsd === 8_000));
  assert.deepEqual(result.alerts.map(row => row.id), compareSnapshots(previous, current).alerts.map(row => row.id));
});

test("unchanged observations, missing quotes, same timestamps, and different mints produce no false alert", () => {
  const previous = snapshotPoint(evidence());
  const current = { ...previous, inspectedAt: "2026-12-08T12:02:00.000Z" };
  assert.equal(compareSnapshots(previous, current).alerts.length, 0);
  assert.equal(compareSnapshots(null, current).alerts.length, 0);
  assert.equal(compareSnapshots(previous, { ...current, quote1000: "not checked" }).alerts.length, 0);
  assert.equal(compareSnapshots(previous, { ...current, inspectedAt: previous.inspectedAt, primaryReserveUsd: 1 }).alerts.length, 0);
  assert.equal(compareSnapshots(previous, { ...current, mint: "E".repeat(32), primaryReserveUsd: 1 }).alerts.length, 0);
});

test("monitor pipeline: baseline → 33.3% reserve loss/status flip/quote loss → unchanged: no duplicate or false alert", async () => {
  const memory = memoryWatch(); const signal = new AbortController().signal;
  const before = inspection(evidence(12_000));
  const after = inspection(evidence(8_000, "2026-12-08T12:02:00.000Z"));
  after.exitQuotes[0].status = "unavailable"; after.exitQuotes[0].reason = "controlled fixture route unavailable";
  after.exitQuotes[0].failureKind = "no-route"; after.assessment = buildAssessment(after, after.exitQuotes);
  const baseline = await checkWatch(memory.store, signal, async () => before);
  assert.equal(baseline.results[0].comparison?.alerts.length, 0);
  memory.nextWindow();
  const changed = await checkWatch(memory.store, signal, async () => after);
  assert.equal(changed.results[0].outcome, "checked");
  assert.deepEqual(changed.results[0].comparison?.alerts.map(alert => alert.rule), ["RESERVE_DROP", "STATUS_ELEVATED", "QUOTE_UNAVAILABLE"]);
  assert.ok(Math.abs(changed.results[0].comparison!.reserveChangePct! + 33.3333333) < 0.00001);
  assert.equal(memory.savedAlerts.size, 3); assert.equal(memory.inserts(), 2);
  memory.nextWindow();
  const same = inspection(evidence(8_000, "2026-12-08T12:04:00.000Z")); same.exitQuotes[0].status = "unavailable";
  same.exitQuotes[0].failureKind = "no-route"; same.assessment = buildAssessment(same, same.exitQuotes);
  assert.equal((await checkWatch(memory.store, signal, async () => same)).results[0].comparison?.alerts.length, 0);
  assert.equal(memory.savedAlerts.size, 3);
  console.log("Controlled two-snapshot proof: $12,000 OBSERVE/available → $8,000 ELEVATED ATTENTION/unavailable; −33.3333%; 3 alert rules, then 0 on unchanged evidence.");
});

test("shared 60s gate does no upstream work on a repeat check; stored cache observations are not reinserted", async () => {
  const memory = memoryWatch(); const signal = new AbortController().signal;
  const report = inspection();
  await checkWatch(memory.store, signal, async () => report);
  const result = await checkWatch(memory.store, signal, async () => { throw new Error("must not inspect"); });
  assert.equal(result.cached, true); assert.equal(result.results.length, 0); assert.equal(memory.inserts(), 1);
  memory.nextWindow();
  await checkWatch(memory.store, signal, async () => ({ ...report, cache: { ...report.cache, hit: true } }));
  assert.equal(memory.inserts(), 1); assert.equal(memory.savedAlerts.size, 0);
});

test("an inspect-stored cache observation can still generate a monitoring alert exactly once", async () => {
  const memory = memoryWatch();
  const old = evidence(12_000); const current = evidence(8_000, "2026-12-08T12:02:00.000Z");
  memory.histories.set(FIXTURE_MINT, [current, old]);
  const result = await checkWatch(memory.store, new AbortController().signal, async () => inspection(current, true));
  assert.equal(result.results[0].comparison?.alerts.length, 2);
  assert.equal(memory.inserts(), 0); assert.equal(memory.savedAlerts.size, 2);
});

test("one failed mint remains explicit and does not discard the other mint's result", async () => {
  const other = "F".repeat(32); const memory = memoryWatch([FIXTURE_MINT, other]);
  const result = await checkWatch(memory.store, new AbortController().signal, async mint => {
    if (mint === other) throw new ServiceError("Market data request failed.");
    return inspection();
  });
  assert.deepEqual(result.results.map(row => row.outcome), ["checked", "failed"]);
  assert.equal(memory.savedAlerts.size, 0);
});

test("Supabase monitoring uses bounded reads and one atomic compare-and-commit RPC with complete alert rows", async () => {
  process.env.SUPABASE_URL = "https://monitor-fixture.invalid"; process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder";
  let writes = 0;
  const before = evidence(12_000); const after = evidence(8_000, "2026-12-08T12:02:00.000Z");
  const alerts = compareSnapshots(snapshotPoint(before), snapshotPoint(after)).alerts;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, "/rest/v1/rpc/commit_watch_check"); assert.equal(init?.method, "POST");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.p_mint, FIXTURE_MINT); assert.equal(body.p_previous_at, before.inspectedAt);
    assert.equal(body.p_evidence.metrics.primaryLiquidityUsd, 8_000); assert.equal(body.p_alerts.length, 2);
    assert.equal(body.p_alerts[0].previous.primaryReserveUsd, 12_000); assert.equal(body.p_alerts[0].current.primaryReserveUsd, 8_000);
    writes++; return new Response(null, { status: 204 });
  };
  await watchStore().commit(FIXTURE_MINT, after, before.inspectedAt, alerts, after.inspectedAt);
  assert.equal(writes, 1);
});

test("missing monitoring schema is explicit and never silently falls back; watch POST validates JSON", async () => {
  process.env.SUPABASE_URL = "https://monitor-fixture.invalid"; process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder";
  globalThis.fetch = async () => Response.json({ code: "PGRST202", message: "placeholder-should-not-leak" }, { status: 404 });
  await assert.rejects(watchStore().add(FIXTURE_MINT), /Apply the Phase 3 schema/);
  const response = await watchPost(new Request("http://test/api/watch", { method: "POST", headers: { "x-forwarded-for": "watch-body" }, body: "not-json" }));
  assert.equal(response.status, 400);
  const read = await watchGet(new Request("http://test/api/watch", { headers: { "x-forwarded-for": "watch-read-error" } }));
  assert.equal(read.status, 503);
  assert.doesNotMatch(JSON.stringify(await read.json()), /placeholder|SUPABASE/);
});

test("watch listing returns previous/current values side by side from latest two stored snapshots", async () => {
  const memory = memoryWatch();
  memory.histories.set(FIXTURE_MINT, [evidence(8_000, "2026-12-08T12:02:00.000Z"), evidence(12_000)]);
  const listing = await listWatch(memory.store);
  assert.equal(listing.tokens[0].comparison?.previous?.primaryReserveUsd, 12_000);
  assert.equal(listing.tokens[0].comparison?.current.primaryReserveUsd, 8_000);
});
