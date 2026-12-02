#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import ts from "typescript";
import { transformAssertions } from "./assertion-transform.js";
import {
  transformExecutionScopes,
  setScopeSourceFiles,
} from "./execution-scope-transform.js";
import { detectFramework, type Framework } from "./framework-detection.js";
import { cleanupAutomaticOptions } from "./auto-options.js";
type Change = { file: string; before: string | null; after: string };
type Entry = {
  file: string;
  before: string | null;
  applied: string;
  backup?: string;
};
type State = {
  version: 1;
  integrationRevision?: number;
  adapterSchema?: 1 | 2;
  framework?: Framework;
  entries: Entry[];
  build: boolean;
  config: string;
  created: string;
  rolledBack?: string;
};
const root = fs.realpathSync(process.cwd()),
  stateDir = path.join(root, ".cucumber-api-report"),
  active = path.join(stateDir, "active.json");
const args = process.argv.slice(2);
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
function relative(file: string): string {
  const p = path.relative(root, path.resolve(file));
  if (p.startsWith("..") || path.isAbsolute(p))
    throw Error("Integration target must stay inside the project");
  return p;
}
function read(file: string): string {
  const target = path.join(root, relative(path.join(root, file)));
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink())
    throw Error("Refusing to modify linked file: " + file);
  const parent = fs.realpathSync(path.dirname(target));
  if (parent !== root && !parent.startsWith(root + path.sep))
    throw Error("Target resolves outside the project: " + file);
  return fs.readFileSync(target, "utf8");
}
function build(): void {
  const r = spawnSync(
    process.platform === "win32" ? (process.env.ComSpec ?? "cmd.exe") : "npm",
    process.platform === "win32"
      ? ["/d", "/s", "/c", "npm run build"]
      : ["run", "build"],
    { cwd: root, stdio: "inherit" },
  );
  if (r.status !== 0) throw Error("Existing TypeScript build failed");
}
function validateBackups(state: State): void {
  // Validate the whole restore set before approval output or the first write.
  for (const e of state.entries)
    if (e.backup) {
      const file = path.resolve(stateDir, e.backup);
      if (
        !file.startsWith(stateDir + path.sep) ||
        !fs.existsSync(file) ||
        fs.lstatSync(file).isSymbolicLink() ||
        !fs.realpathSync(file).startsWith(stateDir + path.sep) ||
        hash(fs.readFileSync(file, "utf8")) !== e.before
      )
        throw Error(
          "Backup integrity check failed. No files restored; existing source and backups retained.",
        );
    }
}
function restore(state: State): void {
  validateBackups(state);
  for (const e of state.entries) {
    const f = path.join(root, e.file);
    if (e.backup)
      fs.writeFileSync(f, fs.readFileSync(path.join(stateDir, e.backup)));
    else if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  if (state.build) build();
}
function sources(dir: string, excluded: Set<string>): string[] {
  const result: string[] = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.isSymbolicLink()) continue;
    const file = path.join(dir, item.name);
    if (
      excluded.has(file) ||
      [
        "node_modules",
        ".git",
        ".cucumber-api-report",
        "reports",
        "report-history",
      ].includes(item.name)
    )
      continue;
    if (item.isDirectory()) {
      if (!fs.existsSync(path.join(file, "package.json")))
        result.push(...sources(file, excluded));
    } else if (
      /\.(?:[cm]?[jt]s)$/.test(item.name) &&
      !/\.d\.[cm]?ts$/.test(item.name)
    )
      result.push(file);
  }
  return result;
}
function transform(
  file: string,
  text: string,
  framework: Framework = "cucumber",
): string {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  if ((sf as any).parseDiagnostics.length)
    throw Error("Cannot safely parse " + relative(file));
  const edits: { start: number; end: number; value: string }[] = [];
  const map: Record<string, string> = {
    playwright: "playwright",
    "playwright-core": "playwright-core",
    "@playwright/test": "playwright-test",
    "playwright-bdd": "playwright-bdd",
  };
  const registrations = new Set<string>(["setWorldConstructor"]);
  function findImports(n: ts.Node): void {
    if (
      ts.isImportSpecifier(n) &&
      (n.propertyName?.text ?? n.name.text) === "setWorldConstructor"
    )
      registrations.add(n.name.text);
    ts.forEachChild(n, findImports);
  }
  findImports(sf);
  let customWorld = false;
  function findRegistration(n: ts.Node): void {
    if (
      ts.isCallExpression(n) &&
      ((ts.isIdentifier(n.expression) &&
        registrations.has(n.expression.text)) ||
        (ts.isPropertyAccessExpression(n.expression) &&
          n.expression.name.text === "setWorldConstructor"))
    )
      customWorld = true;
    ts.forEachChild(n, findRegistration);
  }
  findRegistration(sf);
  if (customWorld && framework === "cucumber")
    map["@cucumber/cucumber"] = "cucumber";
  function visit(n: ts.Node): void {
    let s: ts.Node | undefined;
    if (ts.isImportDeclaration(n) && !n.importClause?.isTypeOnly)
      s = n.moduleSpecifier;
    if (ts.isExportDeclaration(n) && !n.isTypeOnly) s = n.moduleSpecifier;
    if (
      ts.isCallExpression(n) &&
      (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(n.expression) && n.expression.text === "require"))
    )
      s = n.arguments[0];
    if (s && ts.isStringLiteral(s) && map[s.text])
      edits.push({
        start: s.getStart(sf),
        end: s.getEnd(),
        value: JSON.stringify(
          "cucumber-playwright-api-html-report/" + map[s.text],
        ),
      });
    ts.forEachChild(n, visit);
  }
  visit(sf);
  for (const e of edits.sort((a, b) => b.start - a.start))
    text = text.slice(0, e.start) + e.value + text.slice(e.end);
  return transformAssertions(
    file,
    framework === "cucumber" ? text : transformExecutionScopes(file, text),
  );
}
async function approve(changes: Change[], doBuild: boolean): Promise<boolean> {
  console.log("Proposed automatic integration (business code is preserved):");
  for (const c of changes) {
    console.log("\n" + c.file);
    if (c.before === null) console.log("+ " + c.after);
    else {
      const old = c.before.split("\n"),
        next = c.after.split("\n");
      for (let i = 0; i < Math.max(old.length, next.length); i++)
        if (old[i] !== next[i])
          console.log("- " + (old[i] ?? "") + "\n+ " + (next[i] ?? ""));
    }
  }
  console.log(
    "Backups: .cucumber-api-report; rollback refuses to overwrite subsequent edits.",
  );
  if (doBuild)
    console.log(
      "After changes: run the existing npm run build (TypeScript), then validate Cucumber configuration.",
    );
  if (args.includes("--dry-run")) return false;
  if (args.includes("--yes")) return true;
  if (!process.stdin.isTTY)
    throw Error(
      "Approval required. Review setup --dry-run, then use setup --yes for explicitly approved noninteractive changes.",
    );
  const io = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(?:es)?$/i.test(
      (await io.question("Apply these changes? [y/N] ")).trim(),
    );
  } finally {
    io.close();
  }
}
async function upgradeAssertions(previous: State): Promise<void> {
  const excluded = new Set<string>();
  if (fs.existsSync(path.join(root, "tsconfig.json"))) {
    const c = ts.readConfigFile(
      path.join(root, "tsconfig.json"),
      ts.sys.readFile,
    );
    const parsed = ts.parseJsonConfigFileContent(c.config, ts.sys, root);
    if (parsed.options.outDir)
      excluded.add(path.resolve(parsed.options.outDir));
  }
  const changes: Change[] = [];
  for (const f of sources(root, excluded)) {
    if (relative(f) === previous.config || f.includes(".report-original."))
      continue;
    const before = read(relative(f)),
      after = transformAssertions(f, before);
    if (before !== after) changes.push({ file: relative(f), before, after });
  }
  if (!changes.length) {
    console.log("Already configured; no duplicate changes.");
    return;
  }
  const pkg = JSON.parse(read("package.json"));
  const doBuild =
    changes.some((c) => /\.[cm]?ts$/.test(c.file)) &&
    /\btsc\b/.test(pkg.scripts?.build ?? "");
  if (!(await approve(changes, doBuild))) {
    console.log("No changes applied.");
    return;
  }
  const state: State = JSON.parse(JSON.stringify(previous));
  state.integrationRevision = 2;
  state.build ||= doBuild;
  const id = "assertions-" + randomUUID();
  for (const c of changes) {
    let entry = state.entries.find((e) => e.file === c.file);
    if (!entry) {
      const backup = path.join(id, c.file);
      fs.mkdirSync(path.dirname(path.join(stateDir, backup)), {
        recursive: true,
        mode: 0o700,
      });
      fs.writeFileSync(path.join(stateDir, backup), c.before!, { mode: 0o600 });
      entry = {
        file: c.file,
        before: hash(c.before!),
        applied: hash(c.after),
        backup,
      };
      state.entries.push(entry);
    } else entry.applied = hash(c.after);
  }
  try {
    for (const c of changes) fs.writeFileSync(path.join(root, c.file), c.after);
    if (doBuild) build();
    const require = createRequire(path.join(root, "package.json"));
    const { loadConfiguration } = await import(
      pathToFileURL(require.resolve("@cucumber/cucumber/api")).href
    );
    await loadConfiguration({ file: state.config }, { cwd: root });
    fs.writeFileSync(active, JSON.stringify(state, null, 2));
    console.log(
      "Automatic assertion integration upgraded and validated. Original rollback backups retained.",
    );
  } catch (error) {
    for (const c of changes)
      fs.writeFileSync(path.join(root, c.file), c.before!);
    if (doBuild) build();
    throw error;
  } finally {
    cleanupAutomaticOptions();
  }
}
async function setup(): Promise<void> {
  if (fs.existsSync(active)) {
    const state = JSON.parse(fs.readFileSync(active, "utf8")) as State;
    validateBackups(state);
    for (const e of state.entries)
      if (
        !fs.existsSync(path.join(root, e.file)) ||
        hash(read(e.file)) !== e.applied
      )
        throw Error(
          "Managed file changed: " +
            e.file +
            ". Review before running setup/rollback.",
        );
    if (state.adapterSchema !== 2 || !state.framework)
      throw Error(
        "Legacy integration must be rolled back before running setup for the new adapters. Original backups are retained; no files changed.",
      );
    const selected = args.indexOf("--framework");
    if (selected >= 0 && args[selected + 1] !== state.framework)
      throw Error(
        "Changing frameworks requires rollback before setup; no files changed.",
      );
    detectFramework(root, state.framework, state.config);
    if (state.integrationRevision !== 2) {
      await upgradeAssertions(state);
      return;
    }
    console.log("Already configured; no duplicate changes.");
    return;
  }
  const packageFile = path.join(root, "package.json");
  if (!fs.existsSync(packageFile))
    throw Error("Run setup in the automation project containing package.json");
  const pkg = JSON.parse(fs.readFileSync(packageFile, "utf8"));
  const requested = args.indexOf("--config");
  const frameworkArg = args.indexOf("--framework");
  const { framework, version } = detectFramework(
    root,
    frameworkArg >= 0 ? args[frameworkArg + 1] : undefined,
    requested >= 0 ? args[requested + 1] : undefined,
  );
  console.log(
    "Detected " +
      framework +
      " " +
      version +
      "; existing dependencies will not be upgraded.",
  );
  if (
    framework === "cucumber" &&
    requested < 0 &&
    ["cucumber.json", "cucumber.yaml", "cucumber.yml"].some((file) =>
      fs.existsSync(path.join(root, file)),
    )
  )
    throw Error(
      "Existing JSON/YAML Cucumber configuration cannot be safely wrapped by this adapter. No files changed.",
    );
  const candidates =
    framework !== "cucumber"
      ? [
          "playwright.config.ts",
          "playwright.config.mts",
          "playwright.config.cts",
          "playwright.config.js",
          "playwright.config.mjs",
          "playwright.config.cjs",
        ]
      : [
          "cucumber.mjs",
          "cucumber.cjs",
          "cucumber.js",
          "cucumber.mts",
          "cucumber.cts",
          "cucumber.ts",
        ];
  const configs = candidates.filter((n) => fs.existsSync(path.join(root, n)));
  if (requested < 0 && configs.length > 1)
    throw Error(
      "Multiple Cucumber configs found; select one with setup --config <file>",
    );
  const config =
    requested >= 0
      ? relative(args[requested + 1])
      : (configs[0] ??
        (framework !== "cucumber"
          ? "playwright.config." + (pkg.type === "module" ? "mjs" : "cjs")
          : pkg.type === "module"
            ? "cucumber.mjs"
            : "cucumber.cjs"));
  if (!/\.[cm]?[jt]s$/.test(config))
    throw Error(
      "Only JavaScript/TypeScript Cucumber configuration is supported for safe wrapping",
    );
  const existed = fs.existsSync(path.join(root, config));
  const original = existed ? read(config) : null;
  const ext = path.extname(config);
  const copy = config.slice(0, -ext.length) + ".report-original" + ext;
  if (fs.existsSync(path.join(root, copy)))
    throw Error("Backup import filename already exists: " + copy);
  const excluded = new Set<string>();
  if (fs.existsSync(path.join(root, "tsconfig.json"))) {
    const c = ts.readConfigFile(
      path.join(root, "tsconfig.json"),
      ts.sys.readFile,
    );
    const parsed = ts.parseJsonConfigFileContent(c.config, ts.sys, root);
    if (parsed.options.outDir)
      excluded.add(path.resolve(parsed.options.outDir));
  }
  const changes: Change[] = [];
  const sourceFiles = sources(root, excluded);
  if (framework !== "cucumber") setScopeSourceFiles(sourceFiles);
  for (const file of sourceFiles) {
    if (relative(file) === config) continue;
    const before = fs.readFileSync(file, "utf8");
    // bddgen owns generated files and recreates them each execution.
    if (framework === "playwright-bdd" && /^\/\/ Generated from:/.test(before))
      continue;
    const after = transform(file, before, framework);
    if (before !== after) changes.push({ file: relative(file), before, after });
  }
  if (!changes.length)
    throw Error(
      "No supported Playwright package imports found. No files changed. Computed specifiers, external packages and browser-created request contexts need explicit compatibility review.",
    );
  const esm =
    ext === ".mjs" ||
    ext === ".mts" ||
    (![".cjs", ".cts"].includes(ext) && pkg.type === "module");
  const importPath = "./" + path.basename(copy);
  const setupOptions = JSON.stringify(
    args.includes("--diagnostic-errors")
      ? { diagnosticErrorMessages: true }
      : {},
  );
  const api = framework === "cucumber" ? "auto-config" : "playwright-config";
  const wrapper =
    framework === "cucumber"
      ? esm
        ? 'import {fileURLToPath} from "node:url";\nimport {configurationFile} from "cucumber-playwright-api-html-report/auto-config";\nexport default async () => configurationFile(fileURLToPath(new URL(' +
          JSON.stringify(importPath) +
          ", import.meta.url)), " +
          setupOptions +
          ");\n"
        : 'const {configurationFile}=require("cucumber-playwright-api-html-report/auto-config");\nmodule.exports={default:async()=>configurationFile(require("node:path").resolve(__dirname,' +
          JSON.stringify(importPath) +
          ")," +
          setupOptions +
          ")};\n"
      : esm
        ? "export * from " +
          JSON.stringify(importPath) +
          ";\nimport original from " +
          JSON.stringify(importPath) +
          ';\nimport {withPlaywrightReport} from "cucumber-playwright-api-html-report/' +
          api +
          '";\nexport default withPlaywrightReport(original);\n'
        : "const original=require(" +
          JSON.stringify(importPath) +
          ');const {withPlaywrightReport}=require("cucumber-playwright-api-html-report/' +
          api +
          '");module.exports=original.default?{...original,default:withPlaywrightReport(original.default)}:withPlaywrightReport(original);\n';
  const defaultConfig = esm ? "export default {};\n" : "module.exports={};\n";
  changes.push(
    {
      file: copy,
      before: null,
      after:
        framework === "playwright-bdd" && original
          ? transform(copy, original, framework)
          : (original ?? defaultConfig),
    },
    { file: config, before: original, after: wrapper },
  );
  const ignoreBefore = fs.existsSync(path.join(root, ".gitignore"))
    ? read(".gitignore")
    : null;
  const ignoreRules = [
    "/.cucumber-api-report/",
    "/" + copy.replaceAll("\\", "/"),
  ];
  const ignoreAfter =
    (ignoreBefore ?? "").replace(/\s*$/, "") +
    "\n" +
    ignoreRules
      .filter((rule) => !(ignoreBefore ?? "").split(/\r?\n/).includes(rule))
      .join("\n") +
    "\n";
  if (ignoreAfter !== ignoreBefore)
    changes.push({
      file: ".gitignore",
      before: ignoreBefore,
      after: ignoreAfter,
    });
  const doBuild =
    changes.some((c) => /\.[cm]?ts$/.test(c.file)) &&
    /\btsc\b/.test(pkg.scripts?.build ?? "");
  if (!(await approve(changes, doBuild))) {
    console.log("No changes applied.");
    return;
  }
  const id =
      new Date().toISOString().replace(/[:.]/g, "-") +
      "-" +
      randomUUID().slice(0, 8),
    backupRoot = path.join(stateDir, id);
  fs.mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
  const state: State = {
    version: 1,
    integrationRevision: 2,
    adapterSchema: 2,
    framework,
    entries: [],
    build: doBuild,
    config,
    created: new Date().toISOString(),
  };
  for (const c of changes) {
    let backup: string | undefined;
    if (c.before !== null) {
      backup = path.join(id, c.file);
      fs.mkdirSync(path.dirname(path.join(stateDir, backup)), {
        recursive: true,
      });
      fs.writeFileSync(path.join(stateDir, backup), c.before, { mode: 0o600 });
    }
    state.entries.push({
      file: c.file,
      before: c.before === null ? null : hash(c.before),
      applied: hash(c.after),
      backup,
    });
  }
  fs.writeFileSync(
    path.join(backupRoot, "manifest.json"),
    JSON.stringify(state, null, 2),
  );
  try {
    for (const c of changes) fs.writeFileSync(path.join(root, c.file), c.after);
    if (doBuild) build();
    if (framework === "cucumber") {
      const require = createRequire(packageFile);
      const { loadConfiguration } = await import(
        pathToFileURL(require.resolve("@cucumber/cucumber/api")).href
      );
      const resolved = await loadConfiguration({ file: config }, { cwd: root });
      if (!resolved.runConfiguration)
        throw Error("Cucumber configuration did not resolve");
    } else {
      const require = createRequire(packageFile);
      const validation = spawnSync(
        process.execPath,
        [
          require.resolve("@playwright/test/cli"),
          "test",
          "--list",
          "--reporter=list",
          "--config",
          config,
        ],
        { cwd: root, encoding: "utf8" },
      );
      if (validation.status !== 0)
        throw Error(
          "Native Playwright configuration/discovery validation failed; changes restored.\n" +
            validation.stdout +
            validation.stderr,
        );
    }
    fs.writeFileSync(active, JSON.stringify(state, null, 2));
    console.log(
      "Automatic integration applied and configuration validated. Run your existing framework command.",
    );
  } catch (error) {
    restore(state);
    throw error;
  } finally {
    cleanupAutomaticOptions();
  }
}
async function rollback(): Promise<void> {
  if (!fs.existsSync(active)) {
    console.log("No active automatic integration.");
    return;
  }
  const state = JSON.parse(fs.readFileSync(active, "utf8")) as State;
  validateBackups(state);
  for (const e of state.entries)
    if (
      !fs.existsSync(path.join(root, e.file)) ||
      hash(read(e.file)) !== e.applied
    )
      throw Error(
        "Rollback refused: " +
          e.file +
          " changed after setup. Backups were retained.",
      );
  if (
    !(await approve(
      state.entries.map((e) => ({
        file: e.file,
        before: read(e.file),
        after: e.backup
          ? fs.readFileSync(path.join(stateDir, e.backup), "utf8")
          : "[remove generated file]",
      })),
      state.build,
    ))
  )
    return;
  restore(state);
  state.rolledBack = new Date().toISOString();
  fs.writeFileSync(
    path.join(stateDir, "last-rollback.json"),
    JSON.stringify(state, null, 2),
  );
  fs.unlinkSync(active);
  console.log("Original files restored. Backups retained.");
}
try {
  if (fs.existsSync(stateDir) && fs.lstatSync(stateDir).isSymbolicLink())
    throw Error("Integration state directory must not be a symbolic link");
  if (args[0] === "setup" || args[0] === "rollback") {
    const [major, minor] = process.versions.node.split(".").map(Number);
    if (!((major === 22 && minor >= 12) || major === 24))
      throw Error("Supported LTS runtime: Node.js >=22.12 (22.x) or24.x");
    for (let i = 1; i < args.length; i++) {
      if (["--yes", "--dry-run"].includes(args[i])) continue;
      if (args[0] === "setup" && args[i] === "--diagnostic-errors") continue;
      if (
        args[0] === "setup" &&
        ["--config", "--framework"].includes(args[i])
      ) {
        if (!args[i + 1] || args[i + 1].startsWith("--"))
          throw Error("--config requires a filename");
        i++;
        continue;
      }
      throw Error("Unknown option: " + args[i]);
    }
  }
  if (args[0] === "setup") await setup();
  else if (args[0] === "rollback") await rollback();
  else {
    console.log(
      "Usage: cucumber-playwright-api-html-report setup [--framework cucumber|playwright|playwright-bdd] [--dry-run] [--yes] [--config file] [--diagnostic-errors] | rollback [--dry-run] [--yes]",
    );
    if (args[0] && !["--help", "-h"].includes(args[0])) process.exitCode = 1;
  }
} catch (error) {
  console.error(
    "cucumber-api-report: " +
      (error instanceof Error ? error.message : String(error)),
  );
  process.exitCode = 1;
}
