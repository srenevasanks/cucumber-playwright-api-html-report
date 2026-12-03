import path from "node:path";
import { createRequire } from "node:module";
import { initializeHookScope } from "./hook-scope.js";
import { globalHookModules } from "./global-hooks.js";
import { fileURLToPath } from "node:url";
import { projectPrivacy } from "./project-policy.js";
const require = createRequire(import.meta.url);
/** Preserve native runner configuration/reporters; no Cucumber runtime is loaded here. */
export function withPlaywrightReport(
  original: any,
  configURL?: string | URL,
): any {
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
  initializeHookScope(
    projectPrivacy(
      original.metadata?.apiReport,
      Array.isArray(original.projects) ? original.projects : [],
    ),
  );
  const base = configURL
    ? path.dirname(
        configURL instanceof URL ? fileURLToPath(configURL) : configURL,
      )
    : process.cwd();
  return {
    ...original,
    globalSetup: globalHookModules(original.globalSetup, "GLOBAL_SETUP", base),
    globalTeardown: [
      ...(globalHookModules(original.globalTeardown, "GLOBAL_TEARDOWN", base) ??
        []),
      fileURLToPath(new URL("./hook-finalize.js", import.meta.url)),
    ],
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
