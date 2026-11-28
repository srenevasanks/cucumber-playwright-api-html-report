import { reportConfiguration } from "./dist/output.js";
const base = {
  paths: ["examples/features/*.feature"],
  import: [
    "examples-build/steps/world.js",
    "examples-build/steps/diagnostics.js",
  ],
  formatOptions: {
    apiReport: {
      project: "Local API demonstration",
      environment: "loopback",
      safeBodyKeys: ["name", "status", "value"],
      secretValues: ["SYNTHETIC_LABEL_SECRET"],
    },
  },
  publish: false,
};

export default reportConfiguration(
  { ...base, format: ["summary"] },
  process.argv,
  "./dist/formatter.js",
);
export const validation = { ...base, format: ["summary"] };
