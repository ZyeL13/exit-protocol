/** Offline HTML probe; launched without react-server conditions for client hooks. */
import React from "react";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import Home from "../app/page";
import { MintPresets } from "../app/mint-presets";
import { AgentInterpretationView, AssessmentPanel, ExitQuotes, InspectionDossier } from "../app/report-evidence";
import type { InspectionReport } from "../lib/types";

const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (element: React.ReactNode) => string;
};
globalThis.fetch = async () => { throw new Error("Offline rendering must not fetch."); };
const report = JSON.parse(readFileSync(0, "utf8")) as InspectionReport;
const presetSelections: { label: string; mint: string }[] = [];
const presets = MintPresets({ onSelect: mint => { presetSelections[presetSelections.length - 1].mint = mint; } });
for (const button of React.Children.toArray(presets.props.children) as React.ReactElement<{ children: string; onClick: () => void }>[]) {
  presetSelections.push({ label: button.props.children, mint: "" });
  button.props.onClick();
}
process.stdout.write(JSON.stringify({
  presetSelections,
  home: renderToStaticMarkup(<Home/>),
  dossier: renderToStaticMarkup(<InspectionDossier report={report}/>),
  quotes: renderToStaticMarkup(<ExitQuotes report={report}/>),
  assessment: renderToStaticMarkup(<AssessmentPanel report={report} comparison={null} watchBusy={false} onWatch={() => {}}/>),
  agentInterpretation: {
    loading: renderToStaticMarkup(<AgentInterpretationView result={null}/>),
    ai: renderToStaticMarkup(<AgentInterpretationView result={{ text: "Synthesis fixture.", source: "ai" }}/>),
    deterministic: renderToStaticMarkup(<AgentInterpretationView result={{ text: "Deterministic fixture.", source: "deterministic" }}/>)
  }
}));
