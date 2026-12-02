import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
/** Preserve native runner configuration/reporters; no Cucumber runtime is loaded here. */
export function withPlaywrightReport(original: any): any {
  if (!original || typeof original !== "object" || Array.isArray(original))
    throw Error(
      "Playwright configuration must export an object; no configuration was guessed",
    );
  const reporter =
    original.reporter === undefined
      ? [["list"]]
      : typeof original.reporter === "string"
        ? [[original.reporter]]
        : original.reporter;
  if (!Array.isArray(reporter))
    throw Error("Unsupported Playwright reporter configuration");
  return {
    ...original,
    reporter: [
      ...reporter,
      [
        require.resolve("cucumber-playwright-api-html-report/playwright-reporter"),
        {
          ...original.metadata?.apiReport,
          outputDirectory: path.resolve("reports"),
        },
      ],
    ],
  };
}
