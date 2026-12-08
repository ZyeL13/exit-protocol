import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildAssessment } from "../lib/analyzer";
import { getExitQuotes, sellAmountInBaseUnits, USDC_MINT } from "../lib/jupiter";
import { compareSnapshots, snapshotPoint } from "../lib/monitor";
import { quoteFailureLabel } from "../lib/presentation";
import { snapshotRow } from "../lib/supabase";
import type { Assessment, InspectionReport, QuoteFailureKind } from "../lib/types";
import { checkWatch, listWatch } from "../lib/watch";
import { evidence, inspection, memoryWatch } from "./fixtures";

type Rendered = { home: string; dossier: string; quotes: string; assessment: string; presetSelections: { label: string; mint: string }[] };
function render(report: InspectionReport): Rendered {
  const result = spawnSync(process.execPath, ["--import", "tsx", "tests/render-followup.tsx"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)), input: JSON.stringify(report), encoding: "utf8", timeout: 20_000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return JSON.parse(result.stdout) as Rendered;
}

test("PHASE4: overview pins the primary outside the top six, scales bars honestly, and retains the full ledger", () => {
  const report = inspection();
  report.pools = Array.from({ length: 20 }, (_, index) => ({ ...report.pools[0], address: `quote-pool-${index}`,
    name: `MONERO / SOL ${index}`, liquidityUsd: 100_000_000 - index * 1_000_000, isBaseTokenPool: false }));
  report.pools[7] = { ...report.pools[7], address: "sol-usdc-primary", name: "SOL / USDC", liquidityUsd: 14_000_000, isBaseTokenPool: true };
  report.pools.sort((a, b) => b.liquidityUsd! - a.liquidityUsd!);
  report.metrics.primaryLiquidityUsd = 14_000_000;
  report.metrics.poolCount = 20; report.metrics.baseTokenPoolCount = 1;
  const originalOrder = report.pools.map(pool => pool.name);
  assert.ok(report.pools.slice(0, 6).every(pool => !pool.isBaseTokenPool));
  const { dossier } = render(report);
  const overview = dossier.split('<div class="pool-ledger">')[1].split('<p class="source-note">')[0];
  const rows = overview.split('<div class="pool-row">').slice(1);
  assert.equal(rows.length, 6);
  assert.match(rows[0], /<strong>SOL \/ USDC<\/strong>/);
  assert.match(rows[0], /PRIMARY REFERENCE · base-token/);
  assert.ok(Math.abs(Number(rows[0].match(/width:([\d.]+)%/)![1]) - 14) < 1e-10);
  assert.match(rows[1], /width:100%/);
  assert.ok(rows.slice(1).every(row => row.includes("quote-side")));
  assert.deepEqual(rows.slice(1).map(row => row.match(/<strong>(.*?)<\/strong>/)![1]), originalOrder.slice(0, 5));
  assert.equal((overview.match(/PRIMARY REFERENCE/g) ?? []).length, 1);
  const fullLedger = dossier.match(/<tbody>([\s\S]*?)<\/tbody>/)![1];
  assert.deepEqual([...fullLedger.matchAll(/<tr><td>(.*?)<small>/g)].map(match => match[1]), originalOrder);
  assert.equal((dossier.match(/class="pool-card"/g) ?? []).length, 20);
  assert.deepEqual(report.pools.map(pool => pool.name), originalOrder, "rendering must not reorder the full evidence");
});

test("PHASE4: overview handles a quote-side fallback and absent reserve evidence", () => {
  const report = inspection();
  report.pools[0].isBaseTokenPool = false;
  report.pools[0].liquidityUsd = null;
  const { dossier } = render(report);
  const overview = dossier.split('<div class="pool-ledger">')[1].split('<p class="source-note">')[0];
  assert.match(overview, /PRIMARY REFERENCE · quote-side/);
  assert.match(overview, /width:0%/);
  report.pools = [];
  assert.match(render(report).dossier, /Pool evidence is unavailable/);
});

test("PHASE4: Jupiter request and response failures retain their exact kind and human reason", async t => {
  // Advance only the pacing clock; the baseline suite separately checks real request spacing/timeouts.
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const report = evidence();
  const valid = { inputMint: report.token.address, outputMint: USDC_MINT, inAmount: "10000000000", outAmount: "999000000" };
  const cases: { label: string; kind: QuoteFailureKind; reason: RegExp; reply: () => Response }[] = [
    ...[400, 404].map(status => ({ label: `HTTP ${status}`, kind: "no-route" as const, reason: new RegExp(`HTTP ${status}`), reply: () => Response.json({}, { status }) })),
    { label: "HTTP 429", kind: "rate-limited", reason: /HTTP 429.*rate limit/, reply: () => Response.json({}, { status: 429 }) },
    { label: "HTTP 503", kind: "service-rejected", reason: /HTTP 503.*rejected/, reply: () => Response.json({}, { status: 503 }) },
    { label: "HTTP 403", kind: "service-rejected", reason: /HTTP 403.*rejected/, reply: () => Response.json({}, { status: 403 }) },
    { label: "fetch abort", kind: "timeout-or-unreachable", reason: /timed out/, reply: () => { throw new DOMException("fixture abort", "AbortError"); } },
    { label: "unreachable fetch", kind: "timeout-or-unreachable", reason: /could not reach/, reply: () => { throw new TypeError("fixture network failure"); } },
    { label: "invalid JSON", kind: "timeout-or-unreachable", reason: /invalid JSON/, reply: () => new Response("not JSON") },
    { label: "route error", kind: "no-route", reason: /route error/, reply: () => Response.json({ error: "NO_ROUTE" }) },
    { label: "route error code", kind: "no-route", reason: /route error/, reply: () => Response.json({ errorCode: 1 }) },
    ...[undefined, "0", "-1", "bad"].map(outAmount => ({ label: `non-positive output ${outAmount}`, kind: "no-route" as const,
      reason: /no positive USDC output/, reply: () => Response.json({ ...valid, outAmount }) })),
    ...[{ inputMint: "wrong" }, { outputMint: "wrong" }, { inAmount: "1" }].map(patch => ({ label: `mismatch ${Object.keys(patch)[0]}`,
      kind: "invalid-response" as const, reason: /did not match/, reply: () => Response.json({ ...valid, ...patch }) })),
    { label: "u64 output overflow", kind: "invalid-response", reason: /output exceeds.*64-bit/, reply: () => Response.json({ ...valid, outAmount: "18446744073709551616" }) }
  ];
  let requests = 0;
  for (const scenario of cases) {
    now += 2_101;
    t.mock.method(globalThis, "fetch", async () => { requests++; return scenario.reply(); });
    const [quote] = await getExitQuotes(report, undefined, [1_000]);
    assert.equal(quote.status, "unavailable", scenario.label);
    assert.equal(quote.failureKind, scenario.kind, scenario.label);
    assert.match(quote.reason!, scenario.reason, scenario.label);
    assert.equal(quote.outputUsdc, null, scenario.label);
  }
  now += 2_101;
  t.mock.method(globalThis, "fetch", async () => Response.json(valid));
  const [success] = await getExitQuotes(report, undefined, [1_000]);
  assert.equal(success.status, "available"); assert.equal(success.failureKind, null); assert.equal(success.reason, null);
  assert.equal(requests, cases.length);
});

test("PHASE4: every sizing/applicability throw is typed and skips the quote request", async t => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; throw new Error("must not fetch"); });
  const cases: { token: Partial<InspectionReport["token"]>; size?: number; kind: QuoteFailureKind; reason: RegExp }[] = [
    ...[null, 0, -1, NaN, Infinity].map(priceUsd => ({ token: { priceUsd }, kind: "missing-sizing-data" as const, reason: /spot price/ })),
    ...[null, -1, 1.5, 256].map(decimals => ({ token: { decimals }, kind: "missing-sizing-data" as const, reason: /decimals/ })),
    ...[0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1].map(size => ({ token: {}, size, kind: "invalid-sizing" as const, reason: /positive whole dollar/ })),
    { token: { priceUsd: 10_000, decimals: 0 }, kind: "invalid-sizing", reason: /below one/ },
    { token: { priceUsd: 1e-12, decimals: 18 }, kind: "invalid-sizing", reason: /64-bit/ },
    { token: { address: USDC_MINT }, kind: "not-applicable", reason: /already USDC/ }
  ];
  for (const scenario of cases) {
    const report = evidence(); Object.assign(report.token, scenario.token);
    const [quote] = await getExitQuotes(report, undefined, [scenario.size ?? 1_000]);
    assert.equal(quote.status, "unavailable"); assert.equal(quote.failureKind, scenario.kind);
    assert.match(quote.reason!, scenario.reason); assert.equal(quote.inputAmountRaw, null);
  }
  // These exported helper guards also have a typed failure when called directly.
  for (const [args, kind] of [
    [[0, 1, 9], "invalid-sizing"], [[100, 0, 9], "missing-sizing-data"], [[100, 1, -1], "missing-sizing-data"],
    [[100, 1_000, 0], "invalid-sizing"], [[100, 1e-12, 18], "invalid-sizing"]
  ] as const) assert.throws(() => sellAmountInBaseUnits(args[0], args[1], args[2]), error => error instanceof Error && "kind" in error && error.kind === kind);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(getExitQuotes(evidence(), controller.signal), { name: "AbortError" });
  assert.equal(requests, 0);
});

function threeSizeReport(kinds: readonly (QuoteFailureKind | null)[]): InspectionReport {
  const report = inspection();
  report.exitQuotes = [100, 1_000, 10_000].map((sellUsd, index) => ({ ...report.exitQuotes[0], sellUsd,
    status: kinds[index] ? "unavailable" : "available", failureKind: kinds[index],
    reason: kinds[index] ? `Controlled ${kinds[index]} failure.` : null,
    outputUsdc: kinds[index] ? null : sellUsd * 0.999, priceImpactVsSpotPct: index ? 0.8 : -0.8 }));
  report.assessment = buildAssessment(report, report.exitQuotes);
  return report;
}

test("PHASE4: quote-health conclusions render prominently for all quoted, partial, and all missing", () => {
  const cases = [
    { kinds: [null, null, null], headline: "All three exit sizes quoted" },
    { kinds: [null, "rate-limited", null], headline: "2 of 3 exit sizes quoted" },
    { kinds: ["no-route", "timeout-or-unreachable", "missing-sizing-data"], headline: "No exit sizes quoted" }
  ] as const;
  for (const scenario of cases) {
    const report = threeSizeReport(scenario.kinds);
    assert.equal(report.assessment.status, "OBSERVE", "quote availability must not re-grade reserve/authority status");
    assert.equal(report.assessment.quoteHealth.headline, scenario.headline);
    const { assessment } = render(report);
    const prominent = assessment.split("<details>")[0];
    assert.match(prominent, /class="assessment-summary"/); assert.match(prominent, /aria-label="Quote health"/);
    assert.ok(prominent.includes(scenario.headline));
    for (const [index, size] of ["$100", "$1,000", "$10,000"].entries()) {
      assert.ok(prominent.includes(`${size} exit: ${scenario.kinds[index] ? "unavailable" : "live quote"}`));
      if (scenario.kinds[index]) {
        assert.ok(prominent.includes(quoteFailureLabel(scenario.kinds[index])));
        assert.ok(prominent.includes(`Controlled ${scenario.kinds[index]} failure.`));
      }
    }
    if (scenario.kinds.some(kind => kind === null)) {
      assert.ok(prominent.includes("Difference vs CoinGecko spot"));
      assert.ok(prominent.includes("0.8000% above spot")); assert.ok(prominent.includes("0.8000% below spot"));
    }
    assert.match(prominent, /stale prices/);
  }
});

test("PHASE4: insufficient pool evidence and monitor-only quotes retain honest quote-health coverage", () => {
  const report = threeSizeReport([null, "no-route", null]);
  report.pools = []; report.metrics.poolCount = 0; report.metrics.primaryLiquidityUsd = null;
  const insufficient = buildAssessment(report, report.exitQuotes);
  assert.equal(insufficient.status, "INSUFFICIENT DATA"); assert.equal(insufficient.quoteHealth.headline, "2 of 3 exit sizes quoted");
  const monitor = evidence();
  assert.equal(monitor.assessment.quoteHealth.headline, "The $1,000 exit size quoted");
  assert.equal(monitor.assessment.quoteHealth.details.length, 1);
  assert.equal(buildAssessment(monitor).quoteHealth.headline, "No exit sizes checked");
});

const failureKinds: QuoteFailureKind[] = ["no-route", "timeout-or-unreachable", "rate-limited", "missing-sizing-data",
  "invalid-sizing", "invalid-response", "service-rejected", "not-applicable"];
test("PHASE4: the existing available-to-unavailable alert uses distinct typed wording without new triggers", () => {
  const previous = snapshotPoint(evidence());
  const headlines = new Set<string>();
  for (const kind of failureKinds) {
    const report = evidence(120_000, "2026-12-08T12:02:00.000Z");
    Object.assign(report.exitQuotes[0], { status: "unavailable", failureKind: kind, reason: `Controlled ${kind} failure.` });
    report.assessment = buildAssessment(report, report.exitQuotes);
    const current = snapshotPoint(report);
    const { alerts } = compareSnapshots(previous, current);
    assert.deepEqual(alerts.map(alert => alert.rule), ["QUOTE_UNAVAILABLE"]);
    const alert = alerts[0]; headlines.add(alert.headline);
    assert.ok(alert.evidence.join(" ").includes(quoteFailureLabel(kind)));
    assert.ok(alert.evidence.join(" ").includes(`Controlled ${kind} failure.`));
    if (kind === "no-route") assert.match(alert.headline, /route not returned/);
    if (kind === "timeout-or-unreachable" || kind === "rate-limited") {
      assert.match(alert.interpretation, /transient/); assert.match(alert.interpretation, /Retry/);
      assert.match(alert.interpretation, /does not confirm route loss/);
    }
    assert.equal(current.status, "OBSERVE");
    assert.equal(compareSnapshots(null, current).alerts.length, 0);
    assert.equal(compareSnapshots({ ...previous, quote1000: "not checked" }, current).alerts.length, 0);
    assert.equal(compareSnapshots({ ...previous, quote1000: "unavailable" }, current).alerts.length, 0);
  }
  assert.equal(headlines.size, failureKinds.length);
});

test("PHASE4: quote health and failure kind survive the evidence JSON and monitoring history without new columns", async () => {
  const memory = memoryWatch(); const signal = new AbortController().signal;
  const before = inspection();
  await checkWatch(memory.store, signal, async () => before);
  memory.nextWindow();
  const current = inspection(evidence(120_000, "2026-12-08T12:02:00.000Z"));
  Object.assign(current.exitQuotes[0], { status: "unavailable", failureKind: "rate-limited", reason: "Controlled HTTP 429." });
  current.assessment = buildAssessment(current, current.exitQuotes);
  const row = snapshotRow(current);
  assert.deepEqual(Object.keys(row).sort(), ["assessment_status", "evidence", "inspected_at", "pool_count", "primary_liquidity_usd",
    "primary_volume_24h_usd", "token_address", "token_name", "token_symbol"].sort());
  const restored = JSON.parse(JSON.stringify(row.evidence)) as InspectionReport;
  const result = await checkWatch(memory.store, signal, async () => restored);
  assert.deepEqual(result.results[0].comparison?.alerts.map(alert => alert.rule), ["QUOTE_UNAVAILABLE"]);
  const point = (await listWatch(memory.store)).tokens[0].latest!;
  assert.equal(point.quoteFailureKind, "rate-limited");
  assert.ok(point.assessmentEvidence.includes(`Quote health: ${current.assessment.quoteHealth.headline}.`));
  for (const detail of current.assessment.quoteHealth.details) assert.ok(point.assessmentEvidence.includes(detail));
  assert.ok([...memory.savedAlerts.values()][0].current.assessmentEvidence.includes(current.assessment.quoteHealth.details[0]));
});

test("PHASE4: historical evidence without typed failures stays unclassified and readable", () => {
  const previous = snapshotPoint(evidence());
  const legacy = evidence(120_000, "2026-12-08T12:02:00.000Z");
  delete (legacy.assessment as Partial<Assessment>).quoteHealth;
  delete (legacy.exitQuotes[0] as Partial<typeof legacy.exitQuotes[number]>).failureKind;
  legacy.exitQuotes[0].status = "unavailable"; legacy.exitQuotes[0].reason = "Historical unavailable reason";
  const point = snapshotPoint(legacy);
  assert.equal(point.quoteFailureKind, null);
  assert.deepEqual(point.assessmentEvidence, legacy.assessment.evidenceDetected);
  const alert = compareSnapshots(previous, point).alerts[0];
  assert.match(alert.evidence.join(" "), /Failure kind not recorded/);
  assert.match(alert.interpretation, /no failure kind.*Retry/);
});

test("PHASE4: all three preset buttons select their exact mint and the page binds them to the mint input", () => {
  const { home, presetSelections } = render(inspection());
  assert.deepEqual(presetSelections, [
    { label: "LOAD wSOL ↗", mint: "So11111111111111111111111111111111111111112" },
    { label: "LOAD BLESS ↗", mint: "A1t2UviBYwyfYZDJyKY2W6Td8ritgsCriUDuNaAQN49S" },
    { label: "LOAD POPCAT ↗", mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr" }
  ]);
  const buttons = home.match(/<div class="mint-presets"[\s\S]*?<\/div>/)![0];
  for (const { label } of presetSelections) assert.ok(buttons.includes(label));
  assert.equal((buttons.match(/type="button"/g) ?? []).length, 3);
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<MintPresets onSelect=\{setAddress\}/);
  assert.match(page, /<input id="mint" value=\{address\}/);
  assert.doesNotMatch(home, /LIANG|FLOKIMAS|31\.81M|856\.92|1\.998M|998\.54/);
});
