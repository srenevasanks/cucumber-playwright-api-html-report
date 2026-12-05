import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
export type Framework = "cucumber" | "playwright" | "playwright-bdd";
export function installedVersion(
  root: string,
  name: string,
): string | undefined {
  const require = createRequire(path.join(root, "package.json"));
  let file: string;
  try {
    file = require.resolve(name);
  } catch {
    return undefined;
  }
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, "package.json");
    if (fs.existsSync(manifest)) {
      const pkg = JSON.parse(fs.readFileSync(manifest, "utf8"));
      if (pkg.name === name) return pkg.version;
    }
    if (path.dirname(dir) === dir) return undefined;
  }
}
export function detectFramework(
  root: string,
  requested?: string,
  config?: string,
): { framework: Framework; version: string } {
  if (
    requested &&
    !["cucumber", "playwright", "playwright-bdd"].includes(requested)
  )
    throw Error("Unsupported framework selection: " + requested);
  const cuc = installedVersion(root, "@cucumber/cucumber"),
    pw = installedVersion(root, "@playwright/test"),
    bdd = installedVersion(root, "playwright-bdd");
  const hasPwConfig = config
    ? /playwright/.test(config)
    : fs
        .readdirSync(root)
        .some((n) => /^playwright\.config\.[cm]?[jt]s$/.test(n));
  const hasCucConfig = config
    ? /cucumber/.test(config)
    : fs
        .readdirSync(root)
        .some((n) => /^cucumber\.(?:[cm]?[jt]s|json|ya?ml)$/.test(n));
  if (!requested && hasPwConfig && hasCucConfig)
    throw Error(
      "Ambiguous runner configurations. Select --framework; no files changed.",
    );
  const framework = (requested ??
    (hasPwConfig || (!cuc && pw)
      ? bdd
        ? "playwright-bdd"
        : "playwright"
      : cuc
        ? "cucumber"
        : undefined)) as Framework | undefined;
  if (!framework)
    throw Error(
      "No supported installed runner detected; no dependencies were installed or upgraded.",
    );
  const version = framework === "cucumber" ? cuc : pw;
  if (!version)
    throw Error("Selected runner is not installed; no files changed.");
  if (framework === "cucumber" && !/^(12\.2|12\.4|13\.3)\./.test(version))
    throw Error(
      "Cucumber version not in the validated candidate set: " + version,
    );
  if (framework !== "cucumber" && !/^(1\.56|1\.60|1\.65)\./.test(version))
    throw Error(
      "Playwright version not in the validated candidate set: " + version,
    );
  if (
    framework === "playwright-bdd" &&
    (!bdd || !/^(8\.4|9\.0|9\.2)\./.test(bdd))
  )
    throw Error("BDD version not in the validated candidate set: " + bdd);
  return { framework, version };
}
