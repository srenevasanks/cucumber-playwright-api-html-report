import { createRequire } from "node:module";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { writeAutomaticOptions } from "./auto-options.js";
const require = createRequire(import.meta.url);
/** Resolve user profiles with Cucumber's documented public API; never load private parser/path modules. */
export async function configurationFile(
  originalFile: string,
  additions: Record<string, any> = {},
): Promise<Record<string, any>> {
  const { loadConfiguration } = await import("@cucumber/cucumber/api");
  const names: string[] = [];
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--") break;
    if (argv[i] === "--profile" || argv[i] === "-p") names.push(argv[++i]);
    else if (argv[i].startsWith("--profile=")) names.push(argv[i].slice(10));
    else if (/^-p[^-]/.test(argv[i])) names.push(argv[i].slice(2));
  }
  if (!names.length) names.push("default");
  if (new Set(names).size !== names.length)
    throw Error(
      "Repeated profile selections are unsupported; no execution evidence was inferred.",
    );
  const { useConfiguration: base } = await loadConfiguration(
    { file: path.relative(process.cwd(), originalFile), profiles: names },
    { cwd: process.cwd() },
  );
  const options = { ...(base as any).formatOptions?.apiReport, ...additions };
  const requirePaths = [
    require.resolve("cucumber-playwright-api-html-report/bootstrap"),
    ...(base.require ?? []),
  ];
  // Cucumber documents default discovery under features. Custom layouts must provide their own support paths.
  let imports = base.import ?? [];
  if (!base.require?.length && !imports.length) {
    if (
      base.paths.length &&
      !base.paths.every((p) => p.startsWith("features/"))
    )
      throw Error(
        "Custom feature paths without explicit support paths require compatibility review",
      );
    imports = ["features/**/*.@(js|cjs|mjs)"];
  }
  const tags = argv.flatMap((v, i) =>
    v === "--tags" || v === "-t"
      ? [argv[i + 1]]
      : v.startsWith("--tags=")
        ? [v.slice(7)]
        : [],
  );
  const expression = [base.tags, ...tags]
    .filter(Boolean)
    .map((t) => "(" + t + ")")
    .join(" and ");
  const formatterSink = path.posix.join(
    ".cucumber-api-report",
    "formatter-" + randomUUID() + ".tmp",
  );
  const config = {
    ...base,
    require: requirePaths,
    import: imports,
    format: [
      ...(base.format ?? []),
      "cucumber-playwright-api-html-report/cucumber-formatter:" + formatterSink,
    ],
    formatOptions: {
      ...base.formatOptions,
      apiReport: {
        ...options,
        privateFormatterSink: formatterSink,
        outputDirectory: "reports",
        effectiveTagExpression: expression || null,
        tagExpressionSource:
          "Public Cucumber configuration plus documented CLI tags",
      },
    },
  };
  writeAutomaticOptions(options);
  return Object.fromEntries(
    names.map((name, i) => [name, i === 0 ? config : {}]),
  );
}
/** Kept only for explicit object integration; generated setup uses configurationFile. */
export async function configurationProfiles(): Promise<never> {
  throw Error(
    "Regenerate setup through rollback/setup to use public configurationFile resolution.",
  );
}
export const autoConfiguration = configurationProfiles;
