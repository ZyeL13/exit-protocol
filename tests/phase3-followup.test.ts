import { afterFixture } from "./after-fixture";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { POST as inspectPost } from "../app/api/inspect/route";
import { buildAssessment } from "../lib/analyzer";
import { withBudget } from "../lib/budget";
import { inspect } from "../lib/inspection";
import { marketCapTier, MARKET_CAP_GROUPING_NOTE, MARKET_CAP_TIERS } from "../lib/market-cap";
import { compareSnapshots, snapshotPoint } from "../lib/monitor";
import { snapshotHistory } from "../lib/supabase";
import type { InspectionEvidence, InspectionReport } from "../lib/types";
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

const boundaries = [
  { cut: 100_000, below: "<$100K", at: "$100K–$500K", above: "$100K–$500K" },
  { cut: 500_000, below: "$100K–$500K", at: "$500K–$1M", above: "$500K–$1M" },
  { cut: 1_000_000, below: "$500K–$1M", at: "$1M–$5M", above: "$1M–$5M" },
  { cut: 5_000_000, below: "$1M–$5M", at: "$5M–$10M", above: "$5M–$10M" },
  { cut: 10_000_000, below: "$5M–$10M", at: "$10M–$50M", above: "$10M–$50M" },
  { cut: 50_000_000, below: "$10M–$50M", at: "$10M–$50M", above: ">$50M" }
];
for (const { cut, below, at, above } of boundaries) {
  test(`FOLLOWUP: market-cap tier just below, at, and just above $${cut}`, () => {
    assert.equal(marketCapTier(cut - 0.01), below);
    assert.equal(marketCapTier(cut), at);
    assert.equal(marketCapTier(cut + 0.01), above);
  });
}

test("FOLLOWUP: missing/invalid market cap stays unknown; zero is a reported small-cap value", () => {
  for (const cap of [null, NaN, Infinity, -Infinity, -0.01]) assert.equal(marketCapTier(cap), "unknown");
  assert.equal(marketCapTier(0), "<$100K");
});

test("FOLLOWUP: API, cache, and real after() queued snapshot retain known and unknown tiers without extra reads", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  process.env.SUPABASE_URL = "https://followup-fixture.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder";
  for (const [index, cap] of [500_000, null].entries()) {
    const mint = (index ? "V" : "U").repeat(32);
    const expectedTier = index ? "unknown" : "$500K–$1M";
    const lifecycle = afterFixture();
    const rows: { evidence: InspectionEvidence; token_address: string; inspected_at: string }[] = [];
    let marketReads = 0; let inserts = 0;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === "followup-fixture.invalid") {
        assert.equal(url.pathname, "/rest/v1/token_snapshots");
        if (init?.method !== "POST") return Response.json(rows.map(row => ({ evidence: row.evidence })));
        inserts++; rows.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 201 });
      }
      assert.match(url.pathname, new RegExp(`/tokens/${mint}(/info|/pools)?$`));
      marketReads++;
      if (url.pathname.endsWith("/info")) return Response.json({ data: { attributes: { mint_authority: "no", freeze_authority: "no" } } });
      if (url.pathname.endsWith("/pools")) return Response.json({ data: [{ attributes: { address: "known-reserve-pool", reserve_in_usd: "120000", volume_usd: { h24: "120000" } }, relationships: { base_token: { data: { id: `solana_${mint}` } } } }] });
      // Known spot, FDV and reserve must never stand in for a missing market cap.
      return Response.json({ data: { attributes: { name: "Offline tier fixture", symbol: "TIER", price_usd: "1", market_cap_usd: cap === null ? null : String(cap), fdv_usd: "900000000" } } });
    };
    try {
      const response = await lifecycle.run(() => inspectPost(new Request("http://test/api/inspect", {
        method: "POST", headers: { "x-forwarded-for": `followup-tier-${index}` }, body: JSON.stringify({ address: mint })
      })));
      assert.equal(response.status, 200);
      const report = await response.json() as InspectionReport;
      assert.equal(report.token.marketCapUsd, cap);
      assert.equal(report.marketCapTier, expectedTier);
      assert.equal(report.snapshotStorage.status, "queued");
      assert.equal(report.exitQuotes.length, 3);
      assert.equal(inserts, 0); assert.equal(marketReads, 3); assert.equal(lifecycle.pendingTasks(), 1);
      const cached = await withBudget(signal => inspect(mint, signal));
      assert.equal(cached.marketCapTier, expectedTier); assert.equal(cached.cache.hit, true);
      assert.equal(cached.inspectedAt, report.inspectedAt); assert.equal(cached.snapshotStorage.status, "skipped");
      assert.equal(inserts, 0); assert.equal(marketReads, 3); assert.equal(lifecycle.pendingTasks(), 1);
      await lifecycle.close();
      assert.equal(inserts, 1); assert.equal(marketReads, 3);
      assert.equal(rows[0].token_address, mint); assert.equal(rows[0].inspected_at, report.inspectedAt);
      assert.equal(rows[0].evidence.marketCapTier, expectedTier);
      assert.equal((await snapshotHistory(mint))[0].marketCapTier, expectedTier);
      assert.equal("market_cap_tier" in rows[0], false, "the category belongs in evidence, not a new storage column");
    } finally { await lifecycle.close(); }
  }
});

test("FOLLOWUP: monitor reports carry the tier without scheduling an independent write", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    assert.match(url.pathname, /\/tokens\/W{32}(\/pools|\/info)?$/);
    return Response.json(url.pathname.endsWith("/pools") ? { data: [] }
      : { data: { attributes: { market_cap_usd: "50000001" } } });
  };
  const lifecycle = afterFixture();
  try {
    const report = await lifecycle.run(() => withBudget(signal => inspect("W".repeat(32), signal, { monitor: true })));
    assert.equal(report.marketCapTier, ">$50M"); assert.equal(report.snapshotStorage.status, "skipped");
    assert.equal(lifecycle.pendingTasks(), 0);
  } finally { await lifecycle.close(); }
});

test("FOLLOWUP: category changes alone cannot change assessment or trigger a monitoring alert", () => {
  const previous = evidence(); const current = evidence(120_000, "2026-12-08T12:02:00.000Z");
  previous.token.marketCapUsd = 99_999; previous.marketCapTier = marketCapTier(previous.token.marketCapUsd);
  current.token.marketCapUsd = 100_000_000; current.marketCapTier = marketCapTier(current.token.marketCapUsd);
  assert.deepEqual(buildAssessment(previous, previous.exitQuotes), buildAssessment(current, current.exitQuotes));
  assert.equal(compareSnapshots(snapshotPoint(previous), snapshotPoint(current)).alerts.length, 0);
});

type Rendered = { home: string; dossier: string; quotes: string; assessment: string };
function render(report: InspectionReport): Rendered {
  const result = spawnSync(process.execPath, ["--import", "tsx", "tests/render-followup.tsx"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)), input: JSON.stringify(report), encoding: "utf8", timeout: 20_000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return JSON.parse(result.stdout) as Rendered;
}

const uiReport = inspection();
uiReport.token.marketCapUsd = 750_000; uiReport.marketCapTier = "$500K–$1M";
uiReport.tokenInfo.holderCount = 1234; uiReport.tokenInfo.top10HolderSharePct = 12.34;
uiReport.tokenInfo.gtScore = 73.25;
uiReport.tokenInfo.limitations = ["Fixture holder limitation", "Fixture provider limitation"];
uiReport.snapshotStorage = { status: "queued", reason: "Fixture write waits for response close." };
uiReport.pools = Array.from({ length: 8 }, (_, index) => ({ ...uiReport.pools[0], address: `pool-${index}`, name: `Fixture pool ${index}`, dex: `DEX ${index}`, liquidityUsd: 120_000 - index, volume24hUsd: 5_000 + index }));
uiReport.metrics.poolCount = 8; uiReport.metrics.baseTokenPoolCount = 8;
uiReport.exitQuotes = [100, 1_000, 10_000].map((sellUsd, index) => ({ ...uiReport.exitQuotes[0], sellUsd,
  status: index === 2 ? "unavailable" : "available", reason: index === 2 ? "Fixture larger route unavailable" : null,
  failureKind: index === 2 ? "no-route" : null,
  priceImpactVsSpotPct: index ? 0.8 : -0.8, router: `fixture-router-${index}` }));
uiReport.assessment = buildAssessment(uiReport, uiReport.exitQuotes);
const rendered = () => renderedCache ??= render(uiReport);
let renderedCache: Rendered | undefined;

test("FOLLOWUP: rendered page preserves five ordered steps, monitor/watchlist/alerts, and console eyebrow", () => {
  const { home } = rendered();
  assert.deepEqual([...home.matchAll(/<section id="([^"]+)"/g)].map(match => match[1]), ["inspect", "stress-test", "assessment", "monitor", "alert"]);
  for (const label of ["FIELD CONSOLE BUILD 0.1.0", "WATCHLIST", "Check now", "REFRESH HISTORY", "ADD TO WATCHLIST", "RESERVE DOWN ≥25%", "Jupiter"]) assert.ok(home.includes(label), label);
  assert.match(home, /No alert recorded/);
  // Guard the integration points: replacing Home with a Phase-1 skin must fail this check.
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  for (const component of ["InspectionDossier", "ExitQuotes", "AssessmentPanel"]) assert.match(page, new RegExp(`<${component}[^>]*report=\\{report\\}`));
  assert.match(page, /<Comparison previous=\{token\.comparison\.previous\} current=\{token\.comparison\.current\}/);
  assert.match(page, /<AlertCard alert=\{alert\}/);
});

test("FOLLOWUP: rendered dossier retains provider evidence, all mobile pool cards, accessible tabs and queued status", () => {
  const { dossier, quotes, assessment } = rendered();
  assert.equal((dossier.match(/role="tab"/g) ?? []).length, 3);
  assert.equal((dossier.match(/role="tabpanel"/g) ?? []).length, 3);
  assert.equal((dossier.match(/aria-selected="true"/g) ?? []).length, 1);
  assert.equal((dossier.match(/ hidden=""/g) ?? []).length, 2);
  const tabs = [...dossier.matchAll(/role="tab"[^>]*aria-controls="([^"]+)"/g)].map(match => match[1]);
  for (const panelId of tabs) assert.ok(dossier.includes(`id="${panelId}" role="tabpanel"`));
  for (const text of ["OVERVIEW", "POOL EVIDENCE", "DATA NOTES", "Holder count", "Top-10 holder share", "12.34%", "Mint authority", "Freeze authority", "Honeypot flag", "73.25 / 100", "Fixture holder limitation", "Fixture provider limitation", "SNAPSHOT: QUEUED", uiReport.snapshotStorage.reason]) assert.ok(dossier.includes(text), text);
  assert.equal((dossier.match(/class="pool-card"/g) ?? []).length, 8);
  assert.equal((dossier.match(/<tbody>[\s\S]*?<\/tbody>/)?.[0].match(/<tr>/g) ?? []).length, 8);
  assert.ok(dossier.includes("Fixture pool 7")); assert.ok(dossier.includes("DEX 7")); assert.ok(dossier.includes("$119,993")); assert.ok(dossier.includes("$5,007"));
  assert.equal((quotes.match(/class="quote-panel"/g) ?? []).length, 3);
  for (const text of ["$100", "$1,000", "$10,000", "Fixture larger route unavailable", "0.8000% above spot", "0.8000% below spot", "Difference vs CoinGecko spot", "fixture-router-0"]) assert.ok(quotes.includes(text), text);
  for (const text of ["Evidence detected", "Interpretation", "WATCH THIS MINT", "numbered-observations", "Assessment rules, observations &amp; limitations"]) assert.ok(assessment.includes(text), text);
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.report-tabs\{position:sticky/);
  assert.match(css, /@media\(max-width:699px\)\{\s*\.pool-table\{display:none\}\s*\.pool-cards\{display:grid/);
  assert.match(css, /\.compact-facts\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("FOLLOWUP: seven-tier strip highlights only the current category and never guesses an unknown category", () => {
  const { dossier } = rendered();
  assert.ok(dossier.includes("Test-category distribution")); assert.ok(dossier.includes("Other categories have no test history shown"));
  assert.ok(dossier.includes(MARKET_CAP_GROUPING_NOTE));
  const strip = dossier.match(/<ol class="tier-strip"[^>]*>[\s\S]*?<\/ol>/)![0];
  assert.equal((strip.match(/<li/g) ?? []).length, 7);
  assert.equal((strip.match(/aria-current="true"/g) ?? []).length, 1);
  assert.match(strip, /aria-current="true"><span>\$500K–\$1M<\/span>/);
  for (const tier of MARKET_CAP_TIERS) assert.ok(strip.includes(tier.replaceAll("<", "&lt;").replaceAll(">", "&gt;")), tier);
  const unknown = render(inspection()).dossier;
  assert.match(unknown, /TIER: unknown/); assert.match(unknown, /no category is highlighted/);
  assert.equal((unknown.match(/aria-current="true"/g) ?? []).length, 0);
});
