import { world as currentWorld } from "@cucumber/cucumber";
import { registerRecorderProvider } from "./runtime-scope.js";
import type { EvidenceRecorder } from "./capture.js";
const key = Symbol.for("cucumber-playwright-api-html-report.capture-state.v1");
registerRecorderProvider(() => {
  const state = (currentWorld as any)[key];
  return state?.active ? (state.recorder as EvidenceRecorder) : undefined;
}, true);
