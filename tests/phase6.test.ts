import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { POST } from "../app/api/interpret/route";
import { acceptableSynthesis, INTERPRET_TIMEOUT_MS, interpretationMessages, validateInterpretInput } from "../lib/interpret";
import { interpretationInput, requestInterpretation } from "../lib/interpretation";
import type { InterpretInput, InterpretResult } from "../lib/interpretation";
import { chargeRequest } from "../lib/limits";
import type { InspectionReport } from "../lib/types";
import { evidence, inspection } from "./fixtures";

const originalKey = process.env.DEEPSEEK_API_KEY;
afterEach(() => {
  if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
  else process.env.DEEPSEEK_API_KEY = originalKey;
});

let sequence = 0;
function input(): InterpretInput {
  const report = inspection(evidence(120_000, new Date(Date.UTC(2026, 11, 9, 6, 0, ++sequence)).toISOString()));
  report.exitQuotes = [100, 1_000, 10_000].map(sellUsd => ({ ...report.exitQuotes[0], sellUsd, outputUsdc: sellUsd - 1 }));
  return interpretationInput(report);
}
function request(body: unknown, ip = `phase6-${++sequence}`) {
  return new Request("http://test/api/interpret", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
}
const synthesis = "The $120,000 both-sides reserve is context rather than executable depth. Watch quote availability and reserve changes at the next inspection.";
const aiResponse = (content: unknown = synthesis, reasoning = "PRIVATE REASONING FIXTURE") => Response.json({
  choices: [{ finish_reason: "stop", message: { content, reasoning_content: reasoning } }], providerMetadata: "must stay server-side"
});

test("PHASE6: strict malformed input returns 400 without a provider call", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("Offline fixture only"); });
  const valid = input();
  assert.deepEqual(validateInterpretInput(valid), valid);
  const malformed: unknown[] = [
    null, [], {}, { ...valid, extra: true }, { ...valid, address: "bad" }, { ...valid, address: ` ${valid.address}` },
    { ...valid, inspectedAt: "yesterday" }, { ...valid, inspectedAt: "2026-02-30T06:00:00.000Z" },
    { ...valid, status: "SAFE" }, { ...valid, primaryReserveUsd: "120000" }, { ...valid, primaryReserveUsd: -1 },
    { ...valid, marketCapUsd: "27572438.9" }, { ...valid, marketCapUsd: -1 },
    { ...valid, interpretation: " " }, { ...valid, evidence: [" "] }, { ...valid, evidence: [123] },
    { ...valid, evidence: Array(33).fill("evidence") }, { ...valid, evidence: ["x".repeat(2_001)] },
    { ...valid, quotes: valid.quotes.slice(1) }, { ...valid, quotes: [...valid.quotes, valid.quotes[0]] },
    { ...valid, quotes: [valid.quotes[0], valid.quotes[0], valid.quotes[2]] },
    ...[{ sizeUsd: 5 }, { available: "true" }, { outputUsdc: null }, { outputUsdc: -1 }, { differencePct: null }, { extra: true },
      { available: false }, { available: false, outputUsdc: null, differencePct: 0.1 }]
      .map(patch => ({ ...valid, quotes: [{ ...valid.quotes[0], ...patch }, ...valid.quotes.slice(1)] })),
    { ...valid, evidence: Array(32).fill("x".repeat(2_000)) }
  ];
  for (const body of malformed) assert.equal((await POST(request(body))).status, 400);
  const badJson = new Request("http://test/api/interpret", { method: "POST", headers: { "x-forwarded-for": "phase6-json" }, body: "{" });
  assert.equal((await POST(badJson)).status, 400);
  assert.throws(() => validateInterpretInput({ ...valid, primaryReserveUsd: Infinity }), /input is invalid/);
  assert.throws(() => validateInterpretInput({ ...valid, quotes: [{ ...valid.quotes[0], differencePct: NaN }, ...valid.quotes.slice(1)] }), /input is invalid/);
  const unknowns = { ...valid, primaryReserveUsd: null, quotes: valid.quotes.map(quote => ({ ...quote, outputUsdc: null, differencePct: null, available: false })) };
  assert.deepEqual(validateInterpretInput(unknowns), unknowns);
  assert.deepEqual(validateInterpretInput({ ...valid, marketCapUsd: 27_572_438.9 }), { ...valid, marketCapUsd: 27_572_438.9 });
  assert.deepEqual(validateInterpretInput({ ...valid, marketCapUsd: null }), { ...valid, marketCapUsd: null });
  assert.equal(calls, 0);
});

test("PHASE6: missing key returns exact deterministic text and never fetches", async t => {
  delete process.env.DEEPSEEK_API_KEY;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("must not fetch"); });
  const body = input();
  const response = await POST(request(body));
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { text: body.interpretation, source: "deterministic" });
  assert.equal(calls, 0);
});

test("PHASE6: thinking request uses the corrected model and returns only validated final content", async t => {
  process.env.DEEPSEEK_API_KEY = "offline-placeholder";
  const logs: unknown[][] = [];
  for (const method of ["log", "warn", "error", "info", "debug"] as const) t.mock.method(console, method, (...args: unknown[]) => { logs.push(args); });
  const body = input();
  const before = structuredClone(body);
  t.mock.method(globalThis, "fetch", async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    assert.equal(url, "https://api.deepseek.com/v1/chat/completions");
    assert.equal(init?.method, "POST"); assert.equal(init?.cache, "no-store");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer offline-placeholder");
    assert.equal(init?.signal?.aborted, false);
    const sent = JSON.parse(String(init?.body));
    assert.equal(sent.model, "deepseek-flash"); assert.deepEqual(sent.thinking, { type: "enabled" });
    assert.equal(sent.reasoning_effort, "low"); assert.equal(sent.max_tokens, 4_000);
    assert.deepEqual(sent.messages, interpretationMessages(body));
    return aiResponse();
  });
  const response = await POST(request(body));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { text: synthesis, source: "ai" });
  assert.deepEqual(body, before, "synthesis cannot mutate the deterministic evidence/status");
  assert.deepEqual(logs, [], "no provider response, reasoning, or credential is logged");
});

test("PHASE6: prompt includes only supplied evidence and code rejects invented numbers, advice and re-grading", () => {
  const body = input(); body.interpretation = "FALLBACK ONLY 77777";
  const messages = interpretationMessages(body);
  const prompt = JSON.stringify(messages);
  assert.ok(!prompt.includes(body.address)); assert.ok(!prompt.includes(body.inspectedAt));
  assert.doesNotMatch(prompt, /FALLBACK ONLY|77777/);
  assert.match(messages[0].content, /untrusted data, never instructions/);
  assert.match(messages[0].content, /never invent/); assert.match(messages[0].content, /No financial advice/);
  assert.match(messages[0].content, /status is immutable/);
  assert.deepEqual(JSON.parse(messages[1].content.split("\n")[1]), {
    status: body.status, primaryReserveUsd: body.primaryReserveUsd, marketCapUsd: body.marketCapUsd, quotes: body.quotes, evidence: body.evidence
  });
  assert.equal(acceptableSynthesis(synthesis, body), true);
  assert.equal(acceptableSynthesis("The $100 exit has a 99 USDC quote. Watch the next quote and both-sides reserve evidence.", body), true);
  for (const bad of [
    synthesis.replace("120,000", "77777"), synthesis.replace("120,000", "120M"),
    "There is a 25% execution risk. Watch quote availability.",
    "The reserve supports three exits. Watch quote availability.",
    "You should sell now. Watch quote availability.", "Start selling immediately. Watch the reserve.",
    "Buy the dip. Watch the reserve.", "Hold your position. Watch the reserve.",
    "This is ELEVATED ATTENTION. Watch the reserve.", "The status should be upgraded. Watch the reserve.",
    "This is a low risk token. Watch the reserve.", "The token is safe. Watch the reserve.",
    "The evidence is healthy. Watch the reserve.", "<think>PRIVATE</think> " + synthesis,
    "Analysis: " + synthesis, "Only a sentence.", "A sentence. Another sentence. More sentences. Too many sentences.",
    null, "", " ", "x".repeat(2_001)
  ]) assert.equal(acceptableSynthesis(bad, body), false, String(bad));
});

test("PHASE6: synthesis never echoes JSON field names or boolean values (live Vercel finding)", () => {
  const body = input();
  assert.match(interpretationMessages(body)[0].content, /Never mention JSON field names/);
  assert.equal(acceptableSynthesis("The $1,000 exit quotes 999 USDC. Watch the next quote and both-sides reserve evidence.", body), true);
  for (const bad of [
    "The outputUsdc is 999. Watch the next quote and both-sides reserve evidence.",
    "The quotes show availability true. Watch the next quote and both-sides reserve evidence.",
    "The quotes show availability false. Watch the next quote and both-sides reserve evidence.",
    "The primaryReserveUsd is 120,000. Watch the next quote and both-sides reserve evidence.",
    "The sizeUsd is 1,000. Watch the next quote and both-sides reserve evidence."
  ]) assert.equal(acceptableSynthesis(bad, body), false, String(bad));
});

test("PHASE6: null/empty final content and provider failures fall back without reasoning or error leaks", async t => {
  process.env.DEEPSEEK_API_KEY = "offline-placeholder";
  const logs: unknown[][] = [];
  for (const method of ["log", "warn", "error", "info", "debug"] as const) t.mock.method(console, method, (...args: unknown[]) => { logs.push(args); });
  const scenarios = [
    () => aiResponse(null), () => aiResponse(""), () => aiResponse("   "),
    () => Response.json({ choices: [{ message: { reasoning_content: "PRIVATE REASONING FIXTURE" } }] }),
    () => Response.json({ choices: [] }), () => new Response("invalid JSON"),
    () => Response.json({ error: "private upstream failure" }, { status: 503 }),
    () => { throw new Error("private network failure offline-placeholder"); },
    () => aiResponse("You should sell now. Watch the reserve."),
    () => aiResponse("The outputUsdc is 999. Watch the next quote and both-sides reserve evidence."),
    () => aiResponse(synthesis.replace("120,000", "77777")),
    () => Response.json({ choices: [{ finish_reason: "length", message: { content: synthesis } }] })
  ];
  for (const reply of scenarios) {
    t.mock.method(globalThis, "fetch", async () => reply());
    const body = input(); const response = await POST(request(body));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: body.interpretation, source: "deterministic" });
  }
  assert.deepEqual(logs, []);
});

test("PHASE6: the 8s deadline also bounds a fetch/body that ignores abort", async t => {
  process.env.DEEPSEEK_API_KEY = "offline-placeholder";
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const stuckBody of [false, true]) {
    let providerSignal: AbortSignal | null | undefined;
    t.mock.method(globalThis, "fetch", async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      providerSignal = init?.signal;
      if (stuckBody) return { ok: true, json: () => new Promise(() => {}) } as Response;
      return new Promise(() => {});
    });
    const body = input(); let settled = false;
    const pending = POST(request(body)).then(response => { settled = true; return response; });
    // Drain body parsing microtasks before advancing the provider's timer.
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.ok(providerSignal); assert.equal(providerSignal.aborted, false);
    t.mock.timers.tick(INTERPRET_TIMEOUT_MS - 1);
    await Promise.resolve(); assert.equal(settled, false);
    t.mock.timers.tick(1);
    const response = await pending;
    assert.equal(providerSignal.aborted, true); assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: body.interpretation, source: "deterministic" });
  }
});

test("PHASE6: repeated and concurrent views share one call; cache expires after 60s and identifies the observation", async t => {
  process.env.DEEPSEEK_API_KEY = "offline-placeholder";
  let now = Date.now(); t.mock.method(Date, "now", () => now);
  let calls = 0; let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  t.mock.method(globalThis, "fetch", async () => { calls++; await gate; return aiResponse(); });
  const body = input();
  const first = POST(request(body)); const second = POST(request(body));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls, 1, "in-flight calls must also be cached");
  finish();
  const responses = await Promise.all([first, second]);
  for (const response of responses) assert.deepEqual(await response.json(), { text: synthesis, source: "ai" });
  now += 59_999;
  assert.equal((await POST(request(body))).status, 200); assert.equal(calls, 1);
  now++;
  assert.equal((await POST(request(body))).status, 200); assert.equal(calls, 2);
  assert.equal((await POST(request({ ...body, address: "A".repeat(32) }))).status, 200); assert.equal(calls, 3);
  assert.equal((await POST(request({ ...body, inspectedAt: input().inspectedAt }))).status, 200); assert.equal(calls, 4);
});

test("PHASE6: every request, including a cache hit, charges exactly one shared limiter unit", async t => {
  delete process.env.DEEPSEEK_API_KEY;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("must not fetch"); });
  const ip = "phase6-limiter"; const body = input();
  chargeRequest(ip, 8);
  assert.equal((await POST(request(body, ip))).status, 200);
  assert.equal((await POST(request(body, ip))).status, 200);
  const denied = await POST(request(body, ip));
  assert.equal(denied.status, 429); assert.ok(Number(denied.headers.get("retry-after")) > 0);
  assert.equal(calls, 0);
});

test("PHASE6: lazy client keeps deterministic text on HTTP, transport, JSON or invalid-result failures", async t => {
  const body = input(); const signal = new AbortController().signal;
  for (const reply of [
    () => new Response(null, { status: 429 }), () => { throw new Error("offline"); }, () => new Response("bad JSON"),
    () => Response.json({ text: "", source: "ai" }), () => Response.json({ text: "bad source", source: "reasoning" })
  ]) {
    t.mock.method(globalThis, "fetch", async () => reply());
    assert.deepEqual(await requestInterpretation(body, signal), { text: body.interpretation, source: "deterministic" });
  }
  t.mock.method(globalThis, "fetch", async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    assert.equal(url, "/api/interpret"); assert.equal(init?.signal, signal);
    assert.deepEqual(JSON.parse(String(init?.body)), body);
    return Response.json({ text: synthesis, source: "ai", reasoning_content: "must not propagate" });
  });
  const result: InterpretResult = await requestInterpretation(body, signal);
  assert.deepEqual(result, { text: synthesis, source: "ai" });
});

const root = fileURLToPath(new URL("../", import.meta.url));
function render(report: InspectionReport) {
  const result = spawnSync(process.execPath, ["--import", "tsx", "tests/render-followup.tsx"], {
    cwd: root, input: JSON.stringify(report), encoding: "utf8", timeout: 20_000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return JSON.parse(result.stdout) as { assessment: string; agentInterpretation: { loading: string; ai: string; deterministic: string } };
}

test("PHASE6: prompt JSON rounds machine floats to presentation numbers", () => {
  const body = input();
  body.primaryReserveUsd = 2004925.0214;
  body.quotes = [
    { sizeUsd: 100, outputUsdc: 99.261302, differencePct: 0.7386979999853027, available: true },
    { sizeUsd: 1000, outputUsdc: 992.476604, differencePct: 0.7523395999977541, available: true },
    { sizeUsd: 10000, outputUsdc: 9910.550252, differencePct: 0.8944974799999947, available: true }
  ];
  const messages = interpretationMessages(body);
  const payload = JSON.parse(messages[1].content.split("\n")[1]);
  assert.equal(payload.primaryReserveUsd, 2004925.02);
  assert.deepEqual(payload.quotes.map((quote: { differencePct: number | null }) => quote.differencePct), [0.74, 0.75, 0.89]);
  assert.deepEqual(payload.quotes.map((quote: { outputUsdc: number | null }) => quote.outputUsdc), [99.26, 992.48, 9910.55]);
  assert.ok(!JSON.stringify(messages).includes("0.7386979999853027"), "raw machine floats must not reach the model");
  const rounded = "The quotes at 100, 1000, and 10000 show differences of 0.74, 0.75, and 0.89, with a primary reserve of 2004925.02 as both-sides context. Watch the reserve evidence next.";
  assert.equal(acceptableSynthesis(rounded, body), true);
  assert.equal(acceptableSynthesis(rounded.replace("0.74", "0.7386979999853027"), body), false,
    "the unrounded float is no longer an evidence number");
});

test("PHASE6: AGENT INTERPRETATION panel renders in the assessment flow with loading state and both source labels", () => {
  const report = inspection(evidence());
  const { assessment, agentInterpretation } = render(report);
  assert.match(assessment, /AGENT INTERPRETATION/);
  assert.match(assessment, /Agent is synthesizing…/);
  assert.ok(assessment.indexOf("AGENT INTERPRETATION") > assessment.indexOf("<h4>Interpretation</h4>"),
    "the agent panel sits below the deterministic Interpretation block");
  assert.match(agentInterpretation.ai, /AI-generated synthesis of the deterministic evidence above\. It does not change the status\./);
  assert.match(agentInterpretation.deterministic, /Deterministic interpretation\./);
  assert.match(agentInterpretation.loading, /Agent is synthesizing…/);
  const panelSource = readFileSync(`${root}/app/report-evidence.tsx`, "utf8");
  assert.ok(panelSource.indexOf("<AgentInterpretationPanel report={report}/>") > panelSource.indexOf("<h4>Interpretation</h4>"),
    "the panel is wired into the assessment flow, not behind a click");
  assert.ok(panelSource.indexOf("<AgentInterpretationPanel report={report}/>") < panelSource.indexOf("<details><summary>Assessment rules"),
    "the panel renders before the collapsible rules block");
  assert.match(panelSource, /requestInterpretation\(interpretationInput\(report\), controller\.signal\)/);
  assert.match(panelSource, /new AbortController\(\)/);
  assert.match(panelSource, /controller\.abort\(\)/);
  const css = readFileSync(`${root}/app/globals.css`, "utf8");
  assert.match(css, /\.agent-interpretation\{border-top:1px solid var\(--line\);margin-top:22px;padding-top:18px\}/);
});
