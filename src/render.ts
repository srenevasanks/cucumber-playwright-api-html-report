import { buildForensics } from "./forensics.js";
import fs from "node:fs";
import type { ExecutionModel } from "./model.js";
export function renderReport(model: ExecutionModel): string {
  const json = JSON.stringify({ ...model, forensics: buildForensics(model) })
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  let template = fs.readFileSync(
    new URL("./report.html", import.meta.url),
    "utf8",
  );
  if (model.adapter !== "cucumber") {
    // Adapter terminology only: preserve approved markup, styles and interaction code.
    template = template
      .replaceAll("Gherkin", "Framework")
      .replaceAll("Scenario durations · sum", "Test attempt durations · sum")
      .replace(
        /Scenario\s+duration is summed step\/hook duration; run time is wall time\./g,
        "Attempt durations use native results; run time is wall time.",
      )
      .replaceAll("Other Cucumber status", "Other framework status")
      .replaceAll(
        "Cucumber Messages are authoritative",
        "Native Playwright results are authoritative",
      )
      .replaceAll("Cucumber source step failure:", "Source step failure:")
      .replaceAll(
        "Cucumber Playwright API HTML Report",
        model.adapter === "playwright-bdd"
          ? "Playwright-BDD API HTML Report"
          : "Playwright API HTML Report",
      );
  }
  return template.replace("/*REPORT_DATA*/", () => json);
}
