import * as original from "playwright-bdd";
import { fileURLToPath } from "node:url";
import { instrumentTest } from "./playwright-fixtures.js";
import { cleanText } from "./safety.js";
// Do not re-export Node's synthetic CommonJS "module.exports" binding:
// require(ESM) would return the original SDK and bypass our fixtures.
export type * from "playwright-bdd";
export {
  DataTable,
  defineParameterType,
  cucumberReporter,
} from "playwright-bdd";
export const test = instrumentTest(original.test).extend<{
  _apiReportBddMetadata: void;
}>({
  _apiReportBddMetadata: [
    async ({ $uri, $tags, $bddTestData }, use, info) => {
      await info.attach("api-report-bdd-metadata", {
        contentType: "application/vnd.api-report-bdd+json",
        body: JSON.stringify({
          uri: cleanText($uri),
          line: $bddTestData?.pickleLine,
          tags: $tags.slice(0, 100).map((t) => cleanText(t)),
        }),
      });
      await use();
    },
    { auto: true },
  ],
});
// Public generation option makes regenerated tests use the same extended fixture.
// An existing custom test path is retained; setup instruments that source instead.
export const defineBddConfig: typeof original.defineBddConfig = (options) =>
  original.defineBddConfig({
    ...options,
    importTestFrom: options.importTestFrom ?? fileURLToPath(import.meta.url),
  });
export const defineBddProject: typeof original.defineBddProject = (options) =>
  original.defineBddProject({
    ...options,
    importTestFrom: options.importTestFrom ?? fileURLToPath(import.meta.url),
  });
export const createBdd: typeof original.createBdd = ((
  custom?: any,
  options?: any,
) => original.createBdd(custom ?? test, options)) as typeof original.createBdd;
// Preserve the SDK's valid ESM default-namespace import as well as named imports.
export default {
  ...original,
  test,
  createBdd,
  defineBddConfig,
  defineBddProject,
};
