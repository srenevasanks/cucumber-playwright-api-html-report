import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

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
/** Identify this product's existing HTML without reading payloads or following links. */
function ownedReport(file: string): boolean {
  try {
    if (!fs.lstatSync(file).isFile()) return false;
    const fd = fs.openSync(file, "r");
    try {
      const buffer = Buffer.alloc(4096);
      const bytes = fs.readSync(fd, buffer, 0, buffer.length, 0);
      const head = buffer.toString("utf8", 0, bytes);
      return [
        [
          "Cucumber + Playwright API Report",
          "cucumber-playwright-api-html-report.theme",
        ],
        ["Cucumber + Playwright Report", "cucumber-playwright-report.theme"],
      ].some(
        ([title, theme]) =>
          head.includes("<title>" + title + "</title>") &&
          head.includes('"' + theme + '"'),
      );
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // Unidentified/unreadable files belong to the caller, never the archiver.
    return false;
  }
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
    ? fs
        .readdirSync(directory)
        .filter(
          (name) =>
            name.endsWith(".html") && ownedReport(path.join(directory, name)),
        )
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
  const values = argv.flatMap((v, i) =>
    v === "--tags" || v === "-t"
      ? [argv[i + 1]]
      : v.startsWith("--tags=")
        ? [v.slice(7)]
        : [],
  );
  if (
    !argv.some(
      (v) => v === "--profile" || v === "-p" || v.startsWith("--profile="),
    )
  ) {
    const all = [base.tags, ...values].filter(Boolean);
    expression =
      all.length === 0
        ? null
        : all.length === 1
          ? all[0]
          : all.map((t) => "(" + t + ")").join(" and ");
    source = "Documented CLI tag options; no private parser access";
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
