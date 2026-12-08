/** Offline HTML probe; launched without react-server conditions for client hooks. */
import React from "react";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import Home from "../app/page";
import { AssessmentPanel, ExitQuotes, InspectionDossier } from "../app/report-evidence";
import type { InspectionReport } from "../lib/types";

const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (element: React.ReactNode) => string;
};
globalThis.fetch = async () => { throw new Error("Offline rendering must not fetch."); };
const report = JSON.parse(readFileSync(0, "utf8")) as InspectionReport;
process.stdout.write(JSON.stringify({
  home: renderToStaticMarkup(<Home/>),
  dossier: renderToStaticMarkup(<InspectionDossier report={report}/>),
  quotes: renderToStaticMarkup(<ExitQuotes report={report}/>),
  assessment: renderToStaticMarkup(<AssessmentPanel report={report} comparison={null} watchBusy={false} onWatch={() => {}}/>)
}));
