import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

export interface ExecutionIdentity {
  name: string;
  expression: string | null;
  source: string;
  timestamp: string;
  filename: string;
}
export function expressionName(expression: string | null): string {
  if (!expression?.trim()) return "cucumber_execution";
  let value = expression.trim();
  // Cucumber's CLI wraps each --tags argument in parentheses.
  while (value.startsWith("(") && value.endsWith(")")) {
    let depth = 0,
      wraps = true;
    for (let i = 0; i < value.length - 1; i++) {
      if (value[i] === "(") depth++;
      if (value[i] === ")") depth--;
      if (depth === 0) {
        wraps = false;
        break;
      }
    }
    if (!wraps) break;
    value = value.slice(1, -1).trim();
  }
  const simple = /^@[\w.-]+(?:\s+and\s+@[\w.-]+)*$/.test(value);
  const safe = (
    simple
      ? value.replace(/\s+and\s+/g, "_")
      : value.replace(/\(/g, " group ").replace(/\)/g, " end ")
  )
    .replace(/@/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const hash = createHash("sha256")
    .update(expression)
    .digest("hex")
    .slice(0, 10);
  return simple && safe.length <= 100
    ? safe
    : (safe.slice(0, 88) || "tag_expression") + "_" + hash;
}
export function executionIdentity(
  expression: string | null,
  source: string,
  date = new Date(),
): ExecutionIdentity {
  const name = expressionName(expression);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const stamp = `${p.year}${p.month}${p.day}_${p.hour}${p.minute}${p.second}`;
  return {
    name,
    expression,
    source,
    timestamp: date.toISOString(),
    filename: `${name}_${stamp}.html`,
  };
}
export function writeExecutionReport(
  directory: string,
  identity: ExecutionIdentity,
  render: () => string,
  archivePrevious = false,
): string {
  fs.mkdirSync(directory, { recursive: true });
  const history = path.resolve(directory, "../report-history");
  const previous = archivePrevious
    ? fs.readdirSync(directory).filter((name) => name.endsWith(".html"))
    : [];
  if (archivePrevious) fs.mkdirSync(history, { recursive: true });
  const original = identity.filename.replace(/\.html$/, "");
  for (let n = 1; ; n++) {
    const filename = original + (n === 1 ? "" : `_${n}`) + ".html";
    if (archivePrevious && fs.existsSync(path.join(history, filename)))
      continue;
    let fd: number;
    try {
      fd = fs.openSync(path.join(directory, filename), "wx");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw error;
    }
    identity.filename = filename;
    try {
      fs.writeFileSync(fd, render());
    } finally {
      fs.closeSync(fd);
    }
    for (const old of previous) {
      let archived = old,
        suffix = 2;
      while (fs.existsSync(path.join(history, archived)))
        archived = old.replace(/\.html$/, "_" + suffix++ + ".html");
      try {
        fs.renameSync(path.join(directory, old), path.join(history, archived));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    return filename;
  }
}
/** Config adapter for the pinned Cucumber.js 13.3 CLI. Selection is untouched. */
export function reportConfiguration(
  base: Record<string, any>,
  argv = process.argv,
  formatterSpecifier = "cucumber-playwright-api-html-report",
): Record<string, any> {
  let expression: string | null = null,
    source = "unavailable: effective CLI/configuration tags not supplied";
  try {
    if (!/cucumber(?:-js)?(?:\.js)?$/i.test(path.basename(argv[1] ?? "")))
      throw Error();
    const require = createRequire(import.meta.url);
    const lib = path.dirname(require.resolve("@cucumber/cucumber"));
    const version = JSON.parse(
      fs.readFileSync(path.join(lib, "../package.json"), "utf8"),
    ).version;
    if (!/^13\.3\./.test(version)) throw Error();
    const parser = require(
      path.join(lib, "configuration/argv_parser.js"),
    ).default;
    const merge = require(
      path.join(lib, "configuration/merge_configurations.js"),
    ).mergeConfigurations;
    const parsed = parser.parse(argv);
    if (parsed.options.profile.length > 1) throw Error();
    const resolved = merge({}, base, parsed.configuration);
    expression = resolved.tags || "";
    // Preserve the exact original single CLI expression when no config tags apply.
    const values = argv.flatMap((v, i) =>
      v === "--tags" || v === "-t"
        ? [argv[i + 1]]
        : v.startsWith("--tags=")
          ? [v.slice(7)]
          : [],
    );
    if (!base.tags && values.length === 1) expression = values[0];
    source = "Cucumber.js 13.3 CLI parser and configuration merge";
  } catch {
    /* A safe fallback is preferable to a guessed execution label. */
  }
  return {
    ...base,
    format: [...(base.format ?? []), formatterSpecifier],
    formatOptions: {
      ...base.formatOptions,
      apiReport: {
        ...base.formatOptions?.apiReport,
        outputDirectory: "reports",
        effectiveTagExpression: expression,
        tagExpressionSource: source,
      },
    },
  };
}
