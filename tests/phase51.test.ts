import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { InspectionReport } from "../lib/types";
import { evidence, inspection } from "./fixtures";

const root = fileURLToPath(new URL("../", import.meta.url));
const css = readFileSync(`${root}/app/globals.css`, "utf8");
const dossierSource = readFileSync(`${root}/app/report-evidence.tsx`, "utf8");
const pageSource = readFileSync(`${root}/app/page.tsx`, "utf8");
function render(report: InspectionReport) {
  const result = spawnSync(process.execPath, ["--import", "tsx", "tests/render-followup.tsx"], {
    cwd: root, input: JSON.stringify(report), encoding: "utf8", timeout: 20_000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return JSON.parse(result.stdout) as { home: string; dossier: string; quotes: string; assessment: string };
}

test("PHASE51: long fact values stay whole and horizontally reachable in every Fact layout", () => {
  const report = inspection(evidence());
  report.token.totalReserveUsd = 16_050_152_885.37;
  report.token.totalVolume24hUsd = 9_876_543_210.98;
  report.metrics.primaryLiquidityUsd = 120_000;
  const { dossier } = render(report);

  assert.match(dossier, /\$16,050,152,885\.37/);
  assert.match(dossier, /\$9,876,543,210\.98/);
  assert.match(dossier, /Token-total reserve \(provider\)/);
  assert.match(dossier, /PRIMARY POOL TOTAL RESERVE · BOTH SIDES/);
  assert.match(css, /\.compact-facts dd,\.evidence-facts dd,\.pool-card-facts dd\{max-width:100%;white-space:nowrap;overflow-x:auto/,
    "compact facts, overview/notes evidence facts, and mobile pool-card facts must preserve full values with horizontal access");
});

test("PHASE51: both mint inputs stack across tablet widths and retain 44-character support", () => {
  const { home } = render(inspection(evidence()));

  assert.match(home, /id="mint"[^>]*maxLength="44"/);
  assert.match(home, /id="watch-mint"[^>]*maxLength="44"/);
  assert.match(css, /@media\(max-width:900px\)\{\.input-row\{flex-direction:column\}\}/,
    "the input and action must stack throughout the 601–900px band");
  assert.match(css, /\.input-row input\{font-size:clamp\(10px,1\.56vw,12px\)\}/,
    "the 44-character mint must use a responsive monospace size");
  assert.match(css, /@media\(max-width:600px\)\{\.input-row input\{padding:16px 6px\}\}/,
    "mobile input padding must leave enough content width for the 44-character mint");
});

test("PHASE51 sweep: long addresses remain in the rendered report and status is textual", () => {
  const report = inspection(evidence());
  report.token.address = "A".repeat(44);
  report.pools[0].address = "B".repeat(44);
  const { dossier, assessment } = render(report);

  assert.ok(dossier.includes(report.token.address));
  assert.ok(dossier.includes(report.pools[0].address));
  assert.match(css, /\.address\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(dossier, /PRIMARY POOL TOTAL RESERVE · BOTH SIDES/);
  assert.match(dossier, /Token-total reserve \(provider\)/);
  const tabs = [...dossier.matchAll(/role="tab"[^>]*aria-selected="([^"]+)"[^>]*tabindex="([^"]+)"/g)];
  assert.equal(tabs.length, 3);
  assert.deepEqual(tabs.map(([, selected, tabIndex]) => [selected, tabIndex]), [["true", "0"], ["false", "-1"], ["false", "-1"]]);
  assert.match(dossierSource, /event\.key === "ArrowRight"/);
  assert.match(dossierSource, /event\.key === "ArrowLeft"/);
  assert.match(dossierSource, /event\.key === "Home"/);
  assert.match(dossierSource, /event\.key === "End"/);
  assert.match(dossierSource, /tabButtons\.current\[next\]\?\.focus\(\)/);
  assert.match(css, /\.report-tabs\s*\{[^}]*position:\s*sticky;\s*top:\s*0/);
  assert.match(css, /\.report-panel:focus-visible\s*\{[^}]*outline:/);
  assert.match(assessment, /<span class="status-chip observe">OBSERVE<\/span>/);
  assert.match(css, /\.report-tabs button\[aria-selected=true\]\s*\{[^}]*border-bottom-color:[^}]*color:/);
  assert.ok(pageSource.includes('<span className="address">{token.mint}</span>'));
  assert.ok(pageSource.includes('<p className="address">{alert.current.symbol.slice(0, 100)} · {alert.mint}</p>'));
  assert.match(css, /\.table-wrap,\.comparison-wrap\{overflow-x:auto\}/);
});
