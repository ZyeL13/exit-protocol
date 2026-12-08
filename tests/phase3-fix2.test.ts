import { afterFixture } from "./after-fixture";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, test } from "node:test";
import { POST as inspectPost } from "../app/api/inspect/route";
import { withBudget } from "../lib/budget";
import { inspect } from "../lib/inspection";
import { queueSnapshot } from "../lib/snapshot";
import { localHistory, snapshotHistory } from "../lib/supabase";
import type { InspectionEvidence, InspectionReport } from "../lib/types";
import { checkWatch } from "../lib/watch";
import { evidence, inspection, memoryWatch } from "./fixtures";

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

function configure() {
  process.env.COINGECKO_API_KEY = "dummy";
  process.env.SUPABASE_URL = "https://fix2-fixture.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-sensitive-fixture";
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

// Missing sizing fields intentionally avoid Jupiter; every fetch is a fixture.
function marketResponse(url: URL) {
  return Response.json(url.pathname.endsWith("/pools") ? { data: [] }
    : { data: { attributes: { name: "Offline after fixture", symbol: "AFTER", mint_authority: "no" } } });
}

test("FIX2: actual inspect HTTP contract is queued; response close starts one insert and the exact row lands", async () => {
  configure();
  const lifecycle = afterFixture();
  const insertStarted = deferred<void>(); const finishInsert = deferred<void>();
  const rows: { evidence: InspectionEvidence; inspected_at: string; token_address: string }[] = [];
  const requestSignals: AbortSignal[] = [];
  let inserts = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname !== "fix2-fixture.invalid") {
      requestSignals.push(init!.signal!);
      return marketResponse(url);
    }
    assert.equal(url.pathname, "/rest/v1/token_snapshots");
    if (init?.method !== "POST") return Response.json(rows.map(row => ({ evidence: row.evidence })));
    inserts++;
    assert.equal(init.signal?.aborted, false, "the returned request's abort must not cancel the after callback");
    insertStarted.resolve();
    await finishInsert.promise;
    rows.push(JSON.parse(String(init.body)));
    return new Response(null, { status: 201 });
  };
  const mint = "M".repeat(32);
  const response = await lifecycle.run(() => inspectPost(new Request("http://test/api/inspect", {
    method: "POST", headers: { "x-forwarded-for": "fix2-queued-http" }, body: JSON.stringify({ address: mint })
  })));
  assert.equal(response.status, 200);
  const report: InspectionReport = await response.json();
  assert.equal(report.snapshotStorage.status, "queued");
  assert.match(report.snapshotStorage.reason, /after the response.*Queued does not confirm storage/);
  assert.equal(inserts, 0); assert.equal(rows.length, 0);
  assert.equal(lifecycle.pendingTasks(), 1);
  assert.ok(requestSignals.every(signal => signal.aborted), "the completed response budget has already been closed");
  const completion = lifecycle.close();
  try {
    await insertStarted.promise;
    assert.equal(rows.length, 0, "HTTP report was delivered while the deferred insert remains unresolved");
    assert.equal(report.snapshotStorage.status, "queued", "no false stored confirmation is added later");
  } finally { finishInsert.resolve(); await completion; }
  assert.equal(inserts, 1); assert.equal(rows.length, 1);
  assert.equal(rows[0].token_address, mint); assert.equal(rows[0].inspected_at, report.inspectedAt);
  const { snapshotStorage: _storage, cache: _cache, ...expected } = report;
  assert.deepEqual((await snapshotHistory(mint))[0], expected, "the complete evidence can be read after after() finishes");
});

test("FIX2: missing storage configuration skips after() and retains immediate local history", async t => {
  configure(); delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const log = t.mock.method(console, "error", () => {});
  const lifecycle = afterFixture();
  let requests = 0;
  globalThis.fetch = async input => {
    requests++;
    const url = new URL(String(input));
    assert.notEqual(url.hostname, "fix2-fixture.invalid");
    return marketResponse(url);
  };
  const report = await lifecycle.run(() => withBudget(signal => inspect("N".repeat(32), signal)));
  assert.equal(report.snapshotStorage.status, "skipped");
  assert.match(report.snapshotStorage.reason, /Service configuration error/);
  assert.equal(lifecycle.pendingTasks(), 0); assert.equal(requests, 3);
  assert.equal(localHistory(report.token.address)[0].inspectedAt, report.inspectedAt);
  assert.equal(log.mock.calls.length, 1);
  await lifecycle.close();
});

test("FIX2: rejected or throwing after() writes only log safe metadata and preserve the queued response", async t => {
  configure();
  const logs: unknown[][] = [];
  t.mock.method(console, "error", (...values: unknown[]) => { logs.push(values); });
  for (const kind of ["rejected", "thrown"] as const) {
    globalThis.fetch = async () => {
      if (kind === "thrown") throw new Error(process.env.SUPABASE_SERVICE_ROLE_KEY);
      return Response.json({ code: "42501", message: process.env.SUPABASE_SERVICE_ROLE_KEY }, { status: 403 });
    };
    const lifecycle = afterFixture();
    const result = lifecycle.run(() => queueSnapshot(evidence()));
    assert.equal(result.status, "queued");
    await lifecycle.close();
    assert.equal(result.status, "queued");
  }
  assert.equal(logs.length, 2);
  assert.ok(logs.every(values => values[0] === "[snapshot after] Write did not land"));
  const text = JSON.stringify(logs);
  assert.match(text, /permission denied/);
  assert.equal(text.includes(process.env.SUPABASE_SERVICE_ROLE_KEY!), false);
  assert.doesNotMatch(text, /Authorization|Bearer|fix2-fixture\.invalid/);
});

test("FIX2: unavailable request lifecycle reports queue failure without starting a synchronous insert", t => {
  configure(); let fetches = 0;
  t.mock.method(console, "error", () => {});
  globalThis.fetch = async () => { fetches++; throw new Error("must not fetch"); };
  const result = queueSnapshot(evidence());
  assert.equal(result.status, "failed");
  assert.match(result.reason, /could not be queued/);
  assert.equal(fetches, 0);
});

test("FIX2: monitor inspection does not queue an independent snapshot", async () => {
  configure(); const lifecycle = afterFixture();
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    assert.notEqual(url.hostname, "fix2-fixture.invalid");
    return marketResponse(url);
  };
  const report = await lifecycle.run(() => withBudget(signal => inspect("P".repeat(32), signal, { monitor: true })));
  assert.equal(report.snapshotStorage.status, "skipped");
  assert.match(report.snapshotStorage.reason, /commits the snapshot and alerts together/);
  assert.equal(lifecycle.pendingTasks(), 0);
  await lifecycle.close();
});

test("FIX2: watch history and inspect overlap; comparison waits for both and the response waits for commit", async () => {
  const memory = memoryWatch();
  const previous = evidence(12_000); const current = inspection(evidence(8_000, "2026-12-08T12:02:00.000Z"));
  memory.histories.set(previous.token.address, [previous]);
  const history = deferred<InspectionEvidence[]>(); const fresh = deferred<InspectionReport>();
  const commitStarted = deferred<void>(); const commitAllowed = deferred<void>();
  const started: string[] = [];
  const originalCommit = memory.store.commit;
  memory.store.history = () => { started.push("history"); return history.promise; };
  memory.store.commit = async (...args) => { commitStarted.resolve(); await commitAllowed.promise; await originalCommit(...args); };
  let returned = false;
  const pending = withBudget(signal => checkWatch(memory.store, signal, async (_mint, passedSignal, options) => {
    assert.equal(passedSignal, signal);
    assert.deepEqual(options, { monitor: true, slotHeld: true });
    started.push("inspect"); return fresh.promise;
  }), 2_000).then(value => { returned = true; return value; });
  try {
    await delay(0);
    assert.deepEqual(started, ["history", "inspect"], "fresh inspection must start while history is still unresolved");
    fresh.resolve(current); await delay(0);
    assert.equal(memory.inserts(), 0); assert.equal(returned, false);
    history.resolve([previous]); await commitStarted.promise;
    assert.equal(returned, false); assert.equal(memory.savedAlerts.size, 0);
    commitAllowed.resolve();
    const result = await pending;
    assert.equal(result.results[0].outcome, "checked");
    assert.deepEqual(result.results[0].comparison?.alerts.map(alert => alert.rule), ["RESERVE_DROP", "STATUS_ELEVATED"]);
    assert.equal(memory.inserts(), 1); assert.equal(memory.savedAlerts.size, 2);
  } finally {
    history.resolve([previous]); fresh.resolve(current); commitAllowed.resolve(); await pending;
  }
});
