import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { CaptureOptions } from "./safety.js";
import { initializeHookScope } from "./hook-scope.js";
function coordinates() {
  const directory = path.resolve(process.cwd(), ".cucumber-api-report");
  if (fs.existsSync(directory) && fs.lstatSync(directory).isSymbolicLink())
    throw Error("Automatic capture state must not be a symbolic link");
  const supplied = process.env.CUCUMBER_API_REPORT_SETTINGS;
  if (
    supplied &&
    (path.dirname(path.resolve(supplied)) !== directory ||
      !/^runtime-[\w-]+\.json$/.test(path.basename(supplied)))
  )
    throw Error(
      "Automatic capture settings must stay inside the private state directory",
    );
  return {
    directory,
    file:
      process.env.CUCUMBER_API_REPORT_SETTINGS ??
      path.join(directory, "runtime-" + process.pid + ".json"),
  };
}
export function writeAutomaticOptions(options: CaptureOptions): void {
  initializeHookScope(options, true);
  const { directory } = coordinates();
  const file = path.join(directory, "runtime-" + randomUUID() + ".json");
  process.env.CUCUMBER_API_REPORT_SETTINGS = file;
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = path.join(
    directory,
    "runtime-" + process.pid + "-" + randomUUID() + ".tmp",
  );
  try {
    fs.writeFileSync(temporary, JSON.stringify(options), {
      flag: "wx",
      mode: 0o600,
    });
    fs.renameSync(temporary, file);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}
export function readAutomaticOptions(): CaptureOptions {
  const { file } = coordinates();
  if (!fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink())
    throw Error(
      "Automatic capture settings unavailable; use the package setup configuration before running Cucumber",
    );
  return JSON.parse(fs.readFileSync(file, "utf8")) as CaptureOptions;
}
export function cleanupAutomaticOptions(): void {
  const { file } = coordinates();
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
