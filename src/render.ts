import fs from "node:fs";
import type { ExecutionModel } from "./model.js";
export function renderReport(model: ExecutionModel): string {
  const json = JSON.stringify(model)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return fs
    .readFileSync(new URL("./report.html", import.meta.url), "utf8")
    .replace("/*REPORT_DATA*/", () => json);
}
