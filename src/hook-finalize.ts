import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { FullConfig } from "@playwright/test";
import { readHookScopes } from "./hook-scope.js";
import { projectPrivacy } from "./project-policy.js";
let registered = false;
/** Sanitized hook JSON travels with blob shards; no additional HTML is generated. */
export default function finalize(config: FullConfig): void {
  const blob = config.reporter.find((r) => r[0] === "blob");
  if (!blob) return;
  const directory =
    process.env.PLAYWRIGHT_BLOB_OUTPUT_DIR ??
    (process.env.PLAYWRIGHT_BLOB_OUTPUT_FILE
      ? path.dirname(process.env.PLAYWRIGHT_BLOB_OUTPUT_FILE)
      : ((blob[1] as any)?.outputDir ?? "blob-report"));
  const options = projectPrivacy(
    (config.metadata as any)?.apiReport,
    config.projects,
  );
  if (registered) return;
  registered = true;
  // Blob's onEnd replaces its directory after globalTeardown. Export only after it
  // finishes, using one owned, one-shot public Node exit callback (no SDK patches).
  process.once("exit", () => {
    try {
      const scopes = readHookScopes(options).map((h) => ({
        schema: "api-report-hook",
        version: 1,
        id: h.id.replace(/^run:/, ""),
        meta: {
          name: h.scopeName ?? h.text.split(" · Worker ")[0],
          phase: h.phase,
          file: h.sourceFile,
          line: h.sourceLine,
          worker: h.worker,
          project: h.project,
          shard: h.shard,
        },
        started: h.started ?? 0,
        stage: h.captureStage,
        sequence: h.captureOrder,
        captureWarnings: h.captureWarnings,
        omitted: h.captureOmitted,
        status: h.status,
        duration: h.duration,
        error: h.error,
        records: [...h.calls, ...h.assertions],
      }));
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(
        path.join(directory, "api-hooks-" + randomUUID() + ".json"),
        JSON.stringify({
          schema: "api-report-hook-bundle",
          version: 1,
          scopes,
        }),
        { flag: "wx", mode: 0o600 },
      );
    } catch {
      process.stderr.write(
        "[api-report] Hook companion export unavailable; original runner outcome retained.\n",
      );
    }
  });
}
export function mergeHookDirectory(): string | undefined {
  const args = process.argv.slice(2),
    index = args.indexOf("merge-reports");
  if (index < 0) return;
  let directory = process.cwd();
  for (let i = index + 1; i < args.length; i++) {
    if (["--config", "--reporter"].includes(args[i])) {
      i++;
      continue;
    }
    if (args[i].startsWith("-")) continue;
    directory = path.resolve(args[i]);
  }
  return directory;
}
