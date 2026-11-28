import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { reportConfiguration } from "./output.js";
import { writeAutomaticOptions } from "./auto-options.js";
const require = createRequire(import.meta.url),
  bootstrap = require
    .resolve("cucumber-playwright-api-html-report/bootstrap")
    .replaceAll("\\", "/");
function nativeConfiguration() {
  const lib = path.dirname(require.resolve("@cucumber/cucumber"));
  const version = JSON.parse(
    fs.readFileSync(path.join(lib, "../package.json"), "utf8"),
  ).version;
  if (!/^13\.3\./.test(version))
    throw Error("Automatic integration supports Cucumber.js 13.3.x only");
  return {
    resolvePaths: require(path.join(lib, "paths/index.js")).resolvePaths,
    parser: require(path.join(lib, "configuration/argv_parser.js")).default,
    parse: require(path.join(lib, "configuration/parse_configuration.js"))
      .parseConfiguration,
    merge: require(path.join(lib, "configuration/merge_configurations.js"))
      .mergeConfigurations,
  };
}
export async function autoConfiguration(
  original: Record<string, any>,
  additions: Record<string, any> = {},
  definitions = false,
): Promise<Record<string, any>> {
  const native = nativeConfiguration(),
    parsed = native.parser.parse(
      /cucumber(?:-js)?(?:\.js)?$/i.test(path.basename(process.argv[1] ?? ""))
        ? process.argv
        : ["node", "cucumber-js"],
    ),
    keys = [
      "paths",
      "import",
      "require",
      "format",
      "tags",
      "parallel",
      "retry",
      "publish",
      "worldParameters",
      "formatOptions",
      "requireModule",
    ];
  const flat =
    !definitions &&
    (!Object.keys(original).length ||
      Object.keys(original).some((k) => keys.includes(k)));
  const profiles: Record<string, any> = flat
    ? { default: original }
    : { ...original };
  const selected: string[] = parsed.options.profile.length
    ? parsed.options.profile
    : ["default"];
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const bases = selected.map((name) => {
    if (!(name in profiles)) {
      if (name === "default") return {};
      throw Error("Requested Cucumber profile does not exist: " + name);
    }
    if (typeof profiles[name] === "function")
      throw Error(
        "Dynamic function profiles require an explicit compatibility review; no configuration was guessed",
      );
    return native.parse(quiet, "Profile " + name, profiles[name]);
  });
  const merged = native.merge({}, ...bases),
    effective = native.merge({}, merged, parsed.configuration),
    apiReport = {
      ...merged.formatOptions?.apiReport,
      ...additions,
      ...parsed.configuration.formatOptions?.apiReport,
    };
  const first = selected[0],
    last = selected.at(-1)!;
  for (let i = 0; i < selected.length; i++)
    profiles[selected[i]] = { ...bases[i] };
  if (!(effective.require?.length || effective.import?.length)) {
    const resolved = await native.resolvePaths(quiet, process.cwd(), {
      paths: effective.paths ?? [],
    });
    profiles[first].import = resolved.importPaths;
  }
  profiles[first].require = [bootstrap, ...(profiles[first].require ?? [])];
  const target = reportConfiguration({
    ...profiles[last],
    formatOptions: { ...profiles[last].formatOptions, apiReport },
  });
  target.formatOptions.apiReport.effectiveTagExpression = effective.tags || "";
  target.formatOptions.apiReport.tagExpressionSource =
    "Version-checked Cucumber.js 13.3 native profile/CLI parser and merge";
  profiles[last] = target;
  writeAutomaticOptions(apiReport);
  return flat ? profiles.default : profiles;
}
/** Preserve the exact module/profile shape Cucumber loads, including named ESM profiles. */
export async function configurationProfiles(
  original: Record<string, any>,
  additions: Record<string, any> = {},
): Promise<Record<string, any>> {
  let profiles = original;
  if (typeof original.default === "function") {
    if (Object.keys(original).filter((k) => k !== "__esModule").length > 1)
      throw Error(
        "Cucumber does not permit a dynamic default configuration mixed with static named profiles",
      );
    profiles = {
      default: {},
      ...(await Reflect.apply(original.default, undefined, [])),
    };
  }
  return autoConfiguration(profiles, additions, true);
}
