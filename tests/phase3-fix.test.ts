import { afterFixture } from "./after-fixture";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, test } from "node:test";
import { GET as watchGet, POST as watchPost } from "../app/api/watch/route";
import { POST as checkPost } from "../app/api/watch/check/route";
import { GET as cronGet } from "../app/api/watch/cron/route";
import { withBudget } from "../lib/budget";
import { InspectionTimeoutError, ServiceError } from "../lib/errors";
import { inspect } from "../lib/inspection";
import { getExitQuotes, USDC_MINT } from "../lib/jupiter";
import { acquireColdSlot } from "../lib/limits";
import { storageClient } from "../lib/supabase";
import { checkWatch } from "../lib/watch";
import { watchStore } from "../lib/watch-store";
import { evidence, memoryWatch } from "./fixtures";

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

function configureFixtures() {
  process.env.COINGECKO_API_KEY = "dummy";
  process.env.SUPABASE_URL = "https://phase3-fix.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder";
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function tokenResponse(decimals?: number) {
  return Response.json({ data: { attributes: { name: "Offline timing fixture", symbol: "FIX", price_usd: "100", decimals } } });
}

function poolResponse(mint: string) {
  return Response.json({ data: [{ attributes: { address: "fixture-base-pool", name: "FIX / USDC", reserve_in_usd: "120000", volume_usd: { h24: "120000" } },
    relationships: { base_token: { data: { id: `solana_${mint}` } } } }] });
}

function quoteResponse(url: URL) {
  const amount = url.searchParams.get("amount")!;
  return Response.json({ inputMint: url.searchParams.get("inputMint"), outputMint: USDC_MINT, inAmount: amount,
    outAmount: (BigInt(amount) / BigInt(10)).toString(), transaction: null, router: "fixture" });
}

test("B1: cold inspect overlaps slow pools/info with three 2s quotes and queues a 2.25s insert after the response", async t => {
  configureFixtures();
  const mint = "G".repeat(32);
  const lifecycle = afterFixture();
  const started = performance.now();
  const legs: { name: string; startMs: number; endMs: number }[] = [];
  const quoteStarts: number[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const name = url.hostname === "phase3-fix.invalid" ? "storage" : url.hostname === "api.jup.ag" ? `quote-${quoteStarts.length + 1}`
      : url.pathname.endsWith("/pools") ? "pools" : url.pathname.endsWith("/info") ? "info" : "token";
    const leg = { name, startMs: performance.now() - started, endMs: 0 };
    legs.push(leg);
    if (name.startsWith("quote-")) quoteStarts.push(leg.startMs);
    const milliseconds = name === "token" ? 2_100 : name === "pools" ? 4_000 : name === "info" ? 3_500 : name === "storage" ? 2_250 : 2_000;
    await delay(milliseconds, undefined, { signal: init?.signal ?? undefined });
    leg.endMs = performance.now() - started;
    if (name === "storage") {
      assert.equal(init?.signal?.aborted, false, "background storage must have a fresh signal after the response budget closes");
      assert.equal(init?.method, "POST");
      const row = JSON.parse(String(init?.body));
      assert.equal(row.evidence.exitQuotes.length, 3);
      assert.ok(row.evidence.exitQuotes.every((quote: { primaryReserveUsd: number }) => quote.primaryReserveUsd === 120_000));
      return new Response(null, { status: 201 });
    }
    if (name.startsWith("quote-")) return quoteResponse(url);
    if (name === "pools") return poolResponse(mint);
    if (name === "info") return Response.json({ data: { attributes: { mint_authority: "no" } } });
    return tokenResponse(9);
  };
  const report = await lifecycle.run(() => withBudget(signal => inspect(mint, signal)));
  const wallMs = performance.now() - started;
  const leg = (name: string) => legs.find(value => value.name === name)!;
  assert.ok(["token", "pools", "info"].every(name => leg(name).startMs < Math.min(leg("token").endMs, leg("pools").endMs, leg("info").endMs)), "all three market reads start before any completes");
  assert.ok(quoteStarts[0] >= leg("token").endMs, "quotes start after token sizing is ready");
  assert.ok(quoteStarts[0] < leg("pools").endMs && quoteStarts[0] < leg("info").endMs, "pools/info must still be pending when quotes start");
  assert.ok(quoteStarts[1] - quoteStarts[0] >= 2_000 && quoteStarts[2] - quoteStarts[1] >= 2_000, "keyless starts remain at least two seconds apart");
  assert.equal(leg("storage"), undefined, "no synchronous insert on the inspect critical path");
  assert.equal(report.snapshotStorage.status, "queued");
  assert.deepEqual(report.exitQuotes.map(quote => [quote.sellUsd, quote.status]), [[100, "available"], [1_000, "available"], [10_000, "available"]]);
  assert.ok(report.exitQuotes.every(quote => quote.primaryReserveUsd === 120_000 && quote.sellToReservePct === quote.sellUsd / 120_000 * 100));
  assert.ok(report.exitQuotes.every(quote => /\$120,000.*both-sides figure/.test(quote.comparison)));
  assert.ok(wallMs < 8_900, `offline overlap wall ${wallMs.toFixed(1)}ms must leave budget slack`);
  await lifecycle.close();
  assert.ok(leg("storage").startMs >= wallMs, "snapshot starts only after the simulated response close");
  assert.ok(leg("storage").endMs > 9_000, "this fixture's synchronous insert would exceed the unchanged request budget");
  t.diagnostic(`OFFLINE MOCK TIMINGS ${JSON.stringify({ responseMs: +wallMs.toFixed(1), snapshotLandedMs: +(performance.now() - started).toFixed(1), legs: legs.map(value => ({ name: value.name, startMs: +value.startMs.toFixed(1), durationMs: +(value.endMs - value.startMs).toFixed(1) })) })}`);
});

test("B1: missing token decimals waits only for /info fallback, while pools remain pending", async () => {
  configureFixtures();
  const mint = "H".repeat(32);
  const token = deferred<Response>(); const pools = deferred<Response>(); const info = deferred<Response>();
  const quoteStarted = deferred<void>();
  const marketStarts: string[] = [];
  let quoteCalls = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.hostname === "api.jup.ag") { quoteCalls++; quoteStarted.resolve(); return quoteResponse(url); }
    if (url.pathname.endsWith("/pools")) { marketStarts.push("pools"); return pools.promise; }
    if (url.pathname.endsWith("/info")) { marketStarts.push("info"); return info.promise; }
    marketStarts.push("token"); return token.promise;
  };
  const pending = withBudget(signal => inspect(mint, signal, { monitor: true }));
  try {
    assert.deepEqual(marketStarts.sort(), ["info", "pools", "token"]);
    token.resolve(tokenResponse());
    await delay(10);
    assert.equal(quoteCalls, 0, "missing decimals must not be guessed");
    info.resolve(Response.json({ data: { attributes: { decimals: 9 } } }));
    await quoteStarted.promise;
    assert.equal(quoteCalls, 1, "monitor uses only the $1,000 quote before pools resolve");
  } finally {
    token.resolve(tokenResponse()); pools.resolve(poolResponse(mint)); info.resolve(Response.json({ data: { attributes: { decimals: 9 } } }));
  }
  const report = await pending;
  assert.equal(report.token.decimals, 9); assert.equal(report.token.decimalsSource, "info");
  assert.equal(report.exitQuotes[0].sellUsd, 1_000); assert.equal(report.exitQuotes[0].status, "available");
  assert.equal(report.exitQuotes[0].primaryReserveUsd, 120_000);
});

test("B1: a stalled Jupiter request gets the retuned 3s timeout and explicit unavailable evidence", async t => {
  let requestMs = 0;
  globalThis.fetch = async (_input, init) => {
    const started = performance.now(); const signal = init!.signal!;
    return new Promise<Response>((_resolve, reject) => {
      const abort = () => { requestMs = performance.now() - started; reject(signal.reason); };
      if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
    });
  };
  const quotes = await withBudget(signal => getExitQuotes(evidence(), signal, [1_000]));
  assert.equal(quotes[0].status, "unavailable");
  assert.equal(quotes[0].failureKind, "timeout-or-unreachable");
  assert.match(quotes[0].reason!, /timed out/);
  assert.ok(requestMs >= 2_900 && requestMs < 4_000, `Jupiter abort ${requestMs.toFixed(1)}ms`);
  t.diagnostic(`OFFLINE stalled Jupiter fetch aborted after ${requestMs.toFixed(1)}ms.`);
});

test("B2: legitimate 2.1s parallel storage reads succeed under the overall budget", async t => {
  configureFixtures(); let requests = 0;
  globalThis.fetch = async (_input, init) => {
    requests++;
    await delay(2_100, undefined, { signal: init?.signal ?? undefined });
    return Response.json([]);
  };
  const started = performance.now();
  const response = await watchGet(new Request("http://test/api/watch", { headers: { "x-forwarded-for": "fix-storage-latency" } }));
  const elapsed = performance.now() - started;
  assert.equal(response.status, 200); assert.equal((await response.json()).mode, "supabase");
  assert.equal(requests, 2); assert.ok(elapsed >= 2_000 && elapsed < 3_500);
  t.diagnostic(`OFFLINE parallel Supabase selects returned after ${elapsed.toFixed(1)}ms; no short storage override.`);
});

test("B2: actual Supabase builders reject a slow fetch promptly on a 3.5s parent abort without retries", async t => {
  configureFixtures();
  const controller = new AbortController(); let attempts = 0; let abortAt = 0;
  globalThis.fetch = async (_input, init) => {
    attempts++; const signal = init!.signal!;
    return new Promise<Response>((_resolve, reject) => {
      const abort = () => { abortAt = performance.now(); reject(signal.reason); };
      if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
    });
  };
  const started = performance.now();
  const timer = setTimeout(() => controller.abort(), 3_500);
  try {
    // No withBudget race here: both actual client promises must settle themselves.
    await Promise.all([
      assert.rejects(Promise.resolve(storageClient(controller.signal).from("watched_tokens").select("mint").throwOnError()), { name: "AbortError" }),
      assert.rejects(watchStore(controller.signal).list(), error => error instanceof ServiceError && error.status === 503)
    ]);
  } finally { clearTimeout(timer); }
  const elapsed = performance.now() - started;
  assert.equal(attempts, 2, "one fetch per builder; abort must not trigger SDK retries");
  assert.ok(elapsed >= 3_400 && elapsed < 4_000, `storage abort settled in ${elapsed.toFixed(1)}ms`);
  assert.ok(performance.now() - abortAt < 200, "builders settle promptly after abort");
  t.diagnostic(`OFFLINE actual Supabase builders settled in ${elapsed.toFixed(1)}ms, ${(performance.now() - abortAt).toFixed(1)}ms after abort, ${attempts} fetches for 2 builders.`);
});

test("B2: slot abort releases immediately and stale finally/repeated releases cannot unlock a new owner", () => {
  const controller = new AbortController();
  const oldRelease = acquireColdSlot(controller.signal);
  controller.abort();
  const newRelease = acquireColdSlot();
  try {
    oldRelease(); oldRelease();
    assert.throws(() => acquireColdSlot(), /busy/);
    assert.throws(() => acquireColdSlot(controller.signal), { name: "AbortError" });
  } finally { newRelease(); }
  acquireColdSlot()();
});

test("B2: inspect deadline releases its slot while ignored-abort fetch work is still pending", async () => {
  configureFixtures(); const mint = "J".repeat(32);
  const replies = deferred<Response>();
  globalThis.fetch = async () => (await replies.promise).clone();
  let background!: ReturnType<typeof inspect>;
  await assert.rejects(withBudget(signal => { background = inspect(mint, signal); return background; }, 30), InspectionTimeoutError);
  const newRelease = acquireColdSlot();
  try {
    replies.resolve(tokenResponse(9));
    await assert.rejects(background, { name: "AbortError" });
    assert.throws(() => acquireColdSlot(), /busy/, "old inspect finally cannot release the new owner's slot");
  } finally { newRelease(); }
});

test("B2: watch deadline releases its slot while ignored-abort storage work is still pending", async () => {
  const memory = memoryWatch(); const list = deferred<[]>();
  memory.store.list = () => list.promise;
  let background!: ReturnType<typeof checkWatch>;
  await assert.rejects(withBudget(signal => { background = checkWatch(memory.store, signal); return background; }, 30), InspectionTimeoutError);
  const newRelease = acquireColdSlot();
  try {
    list.resolve([]); await background;
    assert.throws(() => acquireColdSlot(), /busy/, "old check finally cannot release the new owner's slot");
  } finally { newRelease(); }
});

test("B2: PGRST205 gives the exact schema-not-ready 503 on list/add/check/cron, never a leaked busy slot", async () => {
  configureFixtures();
  globalThis.fetch = async () => Response.json({ code: "PGRST205", message: "unsafe upstream detail" }, { status: 404 });
  const response = [
    await watchGet(new Request("http://test/api/watch", { headers: { "x-forwarded-for": "fix-schema-get" } })),
    await watchPost(new Request("http://test/api/watch", { method: "POST", body: JSON.stringify({ address: "K".repeat(32) }), headers: { "x-forwarded-for": "fix-schema-add" } })),
    await checkPost(new Request("http://test/api/watch/check", { method: "POST", headers: { "x-forwarded-for": "fix-schema-check" } })),
    await cronGet(new Request("http://test/api/watch/cron", { headers: { "x-forwarded-for": "fix-schema-cron" } }))
  ];
  for (const result of response) {
    assert.equal(result.status, 503);
    assert.deepEqual(await result.json(), { error: "Monitoring storage is not ready. Apply the Phase 3 schema in the SQL Editor." });
  }
});
