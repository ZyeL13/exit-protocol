import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { POST } from "../app/api/interpret/route";
import { acceptableSynthesis, interpretationMessages, validateInterpretInput } from "../lib/interpret";
import { interpretationInput } from "../lib/interpretation";
import type { InterpretInput } from "../lib/interpretation";
import { evidence, inspection } from "./fixtures";

const originalKey = process.env.DEEPSEEK_API_KEY;
afterEach(() => {
  if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
  else process.env.DEEPSEEK_API_KEY = originalKey;
});

let sequence = 100;
function base(): InterpretInput {
  const report = inspection(evidence(120_000, new Date(Date.UTC(2026, 11, 9, 6, 0, ++sequence)).toISOString()));
  report.exitQuotes = [100, 1_000, 10_000].map(sellUsd => ({ ...report.exitQuotes[0], sellUsd, outputUsdc: sellUsd - 1 }));
  return interpretationInput(report);
}
function request(body: unknown, ip = `phase62-${++sequence}`) {
  return new Request("http://test/api/interpret", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
}
/** BLESS-like: reserve 4,622.02, mcap 27,572,438.90 — reserve/mcap is 0.0168%. */
function bless(): InterpretInput {
  const body = base();
  body.primaryReserveUsd = 4_622.02;
  body.marketCapUsd = 27_572_438.9;
  body.quotes = [
    { sizeUsd: 100, outputUsdc: 101.24, differencePct: -1.24, available: true },
    { sizeUsd: 1_000, outputUsdc: 895.31, differencePct: 10.47, available: true },
    { sizeUsd: 10_000, outputUsdc: 2_674.51, differencePct: 73.25, available: true }
  ];
  assert.deepEqual(validateInterpretInput(body), body);
  return body;
}
/** POPCAT-like: reserve 2,025,094.50, mcap 24,639,446.28 — $10,000/reserve is 0.4938%. */
function popcat(): InterpretInput {
  const body = base();
  body.primaryReserveUsd = 2_025_094.5;
  body.marketCapUsd = 24_639_446.28;
  body.quotes = [
    { sizeUsd: 100, outputUsdc: 100.23, differencePct: -0.23, available: true },
    { sizeUsd: 1_000, outputUsdc: 1_002.11, differencePct: -0.21, available: true },
    { sizeUsd: 10_000, outputUsdc: 10_012.58, differencePct: -0.13, available: true }
  ];
  assert.deepEqual(validateInterpretInput(body), body);
  return body;
}

test("PHASE62: prompt allows one bounded comparison and drops the never-calculate ban", () => {
  const prompt = interpretationMessages(bless())[0].content;
  assert.match(prompt, /at most one comparison sentence/);
  assert.match(prompt, /must state both source numbers/);
  assert.match(prompt, /larger or smaller than the primary reserve/);
  assert.match(prompt, /percentage of the market cap/);
  assert.match(prompt, /percentage of the primary reserve/);
  assert.doesNotMatch(prompt, /never calculate/);
  assert.match(prompt, /never invent/);
  assert.match(prompt, /No financial advice/);
  assert.match(prompt, /status is immutable/);
});

test("PHASE62: guard accepts a correct size-vs-reserve direction comparison", () => {
  const body = bless();
  assert.equal(acceptableSynthesis(
    "The $10,000 exit is larger than the $4,622.02 primary reserve, so the quoted $2,674.51 output reflects an exit bigger than the pool's both-sides reserve. Watch the next quote and reserve evidence.", body), true);
  assert.equal(acceptableSynthesis(
    "The $4,622.02 primary reserve is smaller than the $10,000 exit. Watch the next quote and reserve evidence.", body), true);
  assert.equal(acceptableSynthesis(
    "The $10,000 exit is smaller than the $2,025,094.50 primary reserve. Watch the next quote and reserve evidence.", popcat()), true);
});

test("PHASE62: guard accepts a correct reserve/market-cap ratio within tolerance", () => {
  assert.equal(acceptableSynthesis(
    "The $4,622.02 reserve is about 0.02% of the $27,572,438.90 market cap. Watch the next quote and reserve evidence.", bless()), true);
  assert.equal(acceptableSynthesis(
    "The $2,025,094.50 reserve is about 8.22% of the $24,639,446.28 market cap. Watch the next quote and reserve evidence.", popcat()), true);
});

test("PHASE62: guard accepts a correct size/reserve ratio within tolerance", () => {
  assert.equal(acceptableSynthesis(
    "The $10,000 exit is about 0.5% of the $2,025,094.50 primary reserve. Watch the next quote and reserve evidence.", popcat()), true);
  assert.equal(acceptableSynthesis(
    "The $10,000 exit is about 216.36% of the $4,622.02 primary reserve. Watch the next quote and reserve evidence.", bless()), true);
});

test("PHASE62: guard rejects a wrong ratio", () => {
  assert.equal(acceptableSynthesis(
    "The $4,622.02 reserve is about 0.5% of the $27,572,438.90 market cap. Watch the next quote and reserve evidence.", bless()), false);
  assert.equal(acceptableSynthesis(
    "The $10,000 exit is about 0.02% of the $2,025,094.50 primary reserve. Watch the next quote and reserve evidence.", popcat()), false);
  assert.equal(acceptableSynthesis(
    "The $10,000 exit is about 0.03% of the $4,622.02 primary reserve. Watch the next quote and reserve evidence.", bless()), false);
});

test("PHASE62: guard rejects any derived percentage when the needed input is null", () => {
  const noMcap = bless(); noMcap.marketCapUsd = null;
  assert.deepEqual(validateInterpretInput(noMcap), noMcap);
  assert.equal(acceptableSynthesis(
    "The $4,622.02 reserve is about 0.02% of the market cap. Watch the next quote and reserve evidence.", noMcap), false);
  const noReserve = bless(); noReserve.primaryReserveUsd = null;
  assert.deepEqual(validateInterpretInput(noReserve), noReserve);
  assert.equal(acceptableSynthesis(
    "The $10,000 exit is about 0.5% of the primary reserve. Watch the next quote and reserve evidence.", noReserve), false);
  assert.equal(acceptableSynthesis(
    "The $10,000 exit is larger than the primary reserve. Watch the next quote and reserve evidence.", noReserve), false,
    "a comparison naming a reserve that is null in the evidence cannot verify");
});

test("PHASE62: guard rejects a second derived number in the same synthesis", () => {
  assert.equal(acceptableSynthesis(
    "The $4,622.02 reserve is about 0.02% of the $27,572,438.90 market cap, and the $10,000 exit is about 216.36% of the reserve. Watch the next quote and reserve evidence.", bless()), false);
});

test("PHASE62: guard rejects a false direction", () => {
  const body = bless();
  assert.equal(acceptableSynthesis(
    "The $10,000 exit is smaller than the $4,622.02 primary reserve. Watch the next quote and reserve evidence.", body), false);
  assert.equal(acceptableSynthesis(
    "The $4,622.02 primary reserve is larger than the $10,000 exit. Watch the next quote and reserve evidence.", body), false);
  assert.equal(acceptableSynthesis(
    "The $4,622.02 reserve is larger than the $27,572,438.90 market cap. Watch the next quote and reserve evidence.", body), false);
});

test("PHASE62: guard rejects trap, dangerous, advice and re-grade wording", () => {
  const body = bless();
  for (const bad of [
    "This is a liquidity trap. Watch the next quote and reserve evidence.",
    "The $4,622.02 reserve is dangerous. Watch the next quote and reserve evidence.",
    "The $4,622.02 reserve is about 0.02% of the $27,572,438.90 market cap, a liquidity trap. Watch the next quote and reserve evidence.",
    "You should sell now. Watch the reserve.",
    "This is ELEVATED ATTENTION. Watch the reserve.",
    "This is a low risk token. Watch the reserve."
  ]) assert.equal(acceptableSynthesis(bad, body), false, bad);
});

test("PHASE62: 6.1 field-name and availability-boolean rules still reject, each alone", () => {
  const body = bless();
  assert.equal(acceptableSynthesis(
    "The $4,622.02 reserve is about 0.02% of the $27,572,438.90 market cap, and the outputUsdc is 895.31. Watch the next quote and reserve evidence.", body), false);
  assert.equal(acceptableSynthesis(
    "The quotes show availability true. Watch the next quote and both-sides reserve evidence.", body), false);
  assert.equal(acceptableSynthesis(
    "The quotes show availability false. Watch the next quote and both-sides reserve evidence.", body), false);
});

test("PHASE62: a valid comparison synthesis returns source ai end to end", async t => {
  process.env.DEEPSEEK_API_KEY = "offline-placeholder";
  const content = "The $4,622.02 reserve is about 0.02% of the $27,572,438.90 market cap. Watch the next quote and reserve evidence.";
  t.mock.method(globalThis, "fetch", async () => Response.json({ choices: [{ finish_reason: "stop", message: { content } }] }));
  const body = bless(); const response = await POST(request(body));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { text: content, source: "ai" });
});

test("PHASE62: wrong-ratio, verdict-word and false-direction model output falls back to deterministic", async t => {
  process.env.DEEPSEEK_API_KEY = "offline-placeholder";
  const logs: unknown[][] = [];
  for (const method of ["log", "warn", "error", "info", "debug"] as const) t.mock.method(console, method, (...args: unknown[]) => { logs.push(args); });
  const scenarios = [
    "The $4,622.02 reserve is about 0.5% of the $27,572,438.90 market cap. Watch the next quote and reserve evidence.",
    "The $4,622.02 reserve is about 0.02% of the $27,572,438.90 market cap, a liquidity trap. Watch the next quote and reserve evidence.",
    "The $10,000 exit is smaller than the $4,622.02 primary reserve. Watch the next quote and reserve evidence."
  ];
  for (const content of scenarios) {
    t.mock.method(globalThis, "fetch", async () => Response.json({ choices: [{ finish_reason: "stop", message: { content, reasoning_content: "PRIVATE" } }] }));
    const body = bless(); const response = await POST(request(body));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: body.interpretation, source: "deterministic" });
  }
  assert.deepEqual(logs, []);
});

test("PHASE62: missing key returns deterministic text for a market-cap input", async t => {
  delete process.env.DEEPSEEK_API_KEY;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("must not fetch"); });
  const body = bless();
  const response = await POST(request(body));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { text: body.interpretation, source: "deterministic" });
  assert.equal(calls, 0);
});
