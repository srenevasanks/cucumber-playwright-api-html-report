import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { createCapture, type EvidenceRecorder } from "./capture.js";
import {
  registerRecorderProvider,
  withRecorderBinding,
} from "./runtime-scope.js";
import { cleanText, safeError } from "./safety.js";
import { normalizeEvidence, type OwnedEvidence } from "./normalize-evidence.js";
import {
  percentile,
  type ExecutionModel,
  type ExecutionStep,
  type ReportOptions,
} from "./model.js";
export interface HookScope {
  name: string;
  phase: string;
  file?: string;
  line?: number;
  worker?: string;
  project?: string;
  shard?: string;
}
type State = {
  active: boolean;
  recorder: EvidenceRecorder;
  close: (error?: unknown) => void;
  stage: (value: string) => void;
};
const storage = new AsyncLocalStorage<State | undefined>();
export function withoutHookScope<T>(operation: () => T): T {
  return storage.run(undefined, operation);
}
registerRecorderProvider(() => {
  const state = storage.getStore();
  return state ? (state.active ? state.recorder : null) : undefined;
}, true);
const ENV = "API_REPORT_HOOK_RUN";
function directory(): string | undefined {
  const target = process.env[ENV];
  if (!target) return;
  const parent = path.resolve(".cucumber-api-report");
  if (
    path.dirname(target) !== parent ||
    !/^hooks-[\w-]+$/.test(path.basename(target))
  )
    throw Error("Invalid hook evidence coordinate");
  if (
    fs.lstatSync(parent).isSymbolicLink() ||
    fs.lstatSync(target).isSymbolicLink() ||
    path.dirname(fs.realpathSync(target)) !== fs.realpathSync(parent)
  )
    throw Error("Linked hook evidence coordinate refused");
  return target;
}
export function initializeHookScope(
  options: ReportOptions = {},
  forceNew = false,
): void {
  if (!forceNew && directory()) return;
  const parent = path.resolve(".cucumber-api-report");
  if (fs.existsSync(parent) && fs.lstatSync(parent).isSymbolicLink())
    throw Error("Linked capture state refused");
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const target = path.join(parent, "hooks-" + randomUUID());
  fs.mkdirSync(target, { mode: 0o700 });
  fs.writeFileSync(path.join(target, "options.json"), JSON.stringify(options), {
    flag: "wx",
    mode: 0o600,
  });
  process.env[ENV] = target;
}
function optionsForScope(): ReportOptions {
  const dir = directory();
  if (!dir) return {};
  const file = path.join(dir, "options.json");
  if (fs.lstatSync(file).isSymbolicLink() || fs.statSync(file).size > 131072)
    throw Error("Invalid hook options");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
/** Public callback boundary; the original return value, error and callback signature are retained. */
export function withHookScope<T>(
  meta: HookScope,
  operation: () => T,
  defer = false,
  attach?: (
    name: string,
    options: { body: string; contentType: string },
  ) => unknown,
  errorCount?: () => number,
): T {
  const dir = directory();
  if (!dir) return operation();
  const options = optionsForScope(),
    id = randomUUID(),
    started = Date.now();
  const payload: any = {
    schema: "api-report-hook",
    version: 1,
    id,
    meta: {
      name: cleanText(meta.name, options),
      phase: cleanText(meta.phase, options),
      file: meta.file
        ? cleanText(path.basename(meta.file), options)
        : undefined,
      line: meta.line,
      worker: meta.worker ?? process.env.CUCUMBER_WORKER_ID ?? "coordinator",
      project: meta.project ? cleanText(meta.project, options) : undefined,
      shard: meta.shard ? cleanText(meta.shard, options) : undefined,
    },
    started,
    status: "UNKNOWN",
    duration: null,
    records: [],
    stage: meta.phase === "WORKER_FIXTURE" ? "setup" : undefined,
  };
  let bytes = 0;
  let storageWarned = false;
  const file = path.join(dir, id + ".json");
  const persist = () => {
    try {
      const temporary = file + ".tmp";
      fs.writeFileSync(temporary, JSON.stringify(payload), { mode: 0o600 });
      fs.renameSync(temporary, file);
    } catch {
      if (!storageWarned) {
        storageWarned = true;
        process.stderr.write(
          "[api-report] Hook evidence storage unavailable; original execution retained.\n",
        );
      }
    }
  };
  const state: State = {
    active: true,
    stage: (value) => {
      if (state.active) {
        payload.stage = value;
        persist();
      }
    },
    recorder: createCapture({
      options,
      errorCount,
      attach: (body) => {
        if (!state.active) return;
        bytes += Buffer.byteLength(body);
        if (
          bytes > (options.maxEvidenceBytes ?? 16 * 1024 * 1024) ||
          payload.records.length >= (options.maxRecords ?? 10000)
        ) {
          payload.omitted = (payload.omitted ?? 0) + 1;
          persist();
          return;
        }
        payload.records.push(JSON.parse(body));
        persist();
      },
    }),
    close: (error?: unknown) => {
      if (!state.active) return;
      state.active = false;
      payload.duration = Date.now() - started;
      payload.status = error ? "FAILED" : "PASSED";
      if (error) payload.error = safeError(error, options);
      persist();
    },
  };
  persist();
  if (attach)
    try {
      Promise.resolve(
        attach("api-run-scope:" + id, {
          contentType: "application/vnd.api-report-scope+json",
          body: JSON.stringify({ id }),
        }),
      ).catch(() => {});
    } catch {
      /* bounded journal remains available */
    }
  return storage.run(state, () =>
    withRecorderBinding(
      () => (state.active ? state.recorder : undefined),
      () => {
        try {
          const result = operation();
          if (result && typeof (result as any).then === "function")
            return Promise.resolve(result).then(
              (value) => {
                state.close();
                return value;
              },
              (error) => {
                state.close(error);
                throw error;
              },
            ) as T;
          if (!defer) state.close();
          return result;
        } catch (error) {
          state.close(error);
          throw error;
        }
      },
    ),
  );
}
export function closeHookScope(error?: unknown): void {
  storage.getStore()?.close(error);
}
/** Observe public fixture use without changing its returned Promise or argument values. */
export function trackHookUse<Use extends (...args: any[]) => any>(
  use: Use,
): Use {
  const state = storage.getStore();
  if (!state) return use;
  const wrapped = function (this: unknown, ...args: any[]) {
    state.stage("using");
    const result = Reflect.apply(use, this, args);
    if (result && typeof result.then === "function")
      result.then(
        () => state.stage("teardown"),
        () => state.stage("teardown"),
      );
    return result;
  };
  Object.defineProperty(wrapped, "length", { value: use.length });
  return wrapped as Use;
}
export function wrapRunHook<T extends (...args: any[]) => any>(
  fn: T,
  meta: HookScope,
): T {
  const wrapped = function (this: unknown, ...args: any[]) {
    const callback =
      typeof args.at(-1) === "function" ? args.at(-1) : undefined;
    return withHookScope(
      meta,
      () => {
        if (callback)
          args[args.length - 1] = (...values: any[]) => {
            closeHookScope(values[0]);
            return callback(...values);
          };
        return Reflect.apply(fn, this, args);
      },
      !!callback,
    );
  };
  Object.defineProperty(wrapped, "length", { value: fn.length });
  return wrapped as T;
}
export function readHookScopes(
  options: ReportOptions = {},
  sourceDirectory?: string,
): ExecutionStep[] {
  const dir = sourceDirectory ?? directory();
  if (!dir) return [];
  const steps: ExecutionStep[] = [];
  const starts = new Map<string, number>();
  let total = 0;
  for (const name of fs
    .readdirSync(dir)
    .filter((n) => /^[\w-]+\.json$/.test(n) && n !== "options.json")
    .slice(0, 10000)) {
    try {
      const file = path.join(dir, name),
        stat = fs.lstatSync(file);
      total += stat.size;
      if (
        stat.isSymbolicLink() ||
        stat.size > 16 * 1024 * 1024 ||
        total > 64 * 1024 * 1024
      )
        continue;
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const v of parsed.schema === "api-report-hook-bundle" &&
      parsed.version === 1 &&
      Array.isArray(parsed.scopes)
        ? parsed.scopes.slice(0, 10000)
        : [parsed]) {
        if (
          !v ||
          v.schema !== "api-report-hook" ||
          v.version !== 1 ||
          typeof v.id !== "string" ||
          !v.meta ||
          !Array.isArray(v.records)
        )
          continue;
        const step: ExecutionStep = {
          id: "run:" + v.id,
          text:
            cleanText(String(v.meta.name), options) +
            " · Worker " +
            cleanText(String(v.meta.worker), options) +
            (v.meta.project
              ? " · " + cleanText(String(v.meta.project), options)
              : "") +
            (v.meta.shard
              ? " · Shard " + cleanText(String(v.meta.shard), options)
              : ""),
          keyword: "",
          semantic: "",
          kind: "hook",
          phase: cleanText(String(v.meta.phase), options),
          sourceFile: v.meta.file
            ? cleanText(String(v.meta.file), options)
            : undefined,
          sourceLine: Number.isInteger(v.meta.line) ? v.meta.line : undefined,
          worker: cleanText(String(v.meta.worker), options),
          scopeName: cleanText(String(v.meta.name), options),
          project: v.meta.project
            ? cleanText(String(v.meta.project), options)
            : undefined,
          shard: v.meta.shard
            ? cleanText(String(v.meta.shard), options)
            : undefined,
          started: Number.isFinite(v.started) ? v.started : undefined,
          captureStage: ["setup", "using", "teardown"].includes(v.stage)
            ? v.stage
            : undefined,
          captureOmitted:
            Number.isSafeInteger(v.omitted) && v.omitted > 0
              ? v.omitted
              : undefined,
          status: ["PASSED", "FAILED", "SKIPPED"].includes(v.status)
            ? v.status
            : "UNKNOWN",
          duration: Number.isFinite(v.duration) ? v.duration : null,
          error: v.error
            ? safeError({ message: String(v.error) }, options)
            : undefined,
          calls: [],
          assertions: [],
          attachments: [],
        };
        const records = new Map<string, OwnedEvidence>(),
          assertions: OwnedEvidence[] = [];
        for (const value of v.records.slice(0, options.maxRecords ?? 10000)) {
          if (
            !value ||
            value.schema !== "cucumber-playwright-evidence" ||
            value.version !== 1
          )
            continue;
          if (
            value.kind === "http" &&
            typeof value.id === "string" &&
            typeof value.url === "string" &&
            typeof value.method === "string" &&
            value.request &&
            value.response &&
            Number.isFinite(value.order) &&
            (value.response.status === null ||
              Number.isInteger(value.response.status)) &&
            (value.elapsed === null || Number.isFinite(value.elapsed))
          ) {
            if (!records.has(value.id) || value.phase === "complete")
              records.set(value.id, { value, owner: step });
          } else if (
            value.kind === "assertion" &&
            typeof value.id === "string" &&
            typeof value.passed === "boolean" &&
            !assertions.some((a) => a.value.id === value.id)
          )
            assertions.push({ value, owner: step });
        }
        normalizeEvidence(records, assertions, options);
        starts.set(step.id, Number.isFinite(v.started) ? v.started : 0);
        steps.push(step);
      }
    } catch {
      /* malformed or interrupted writes never become invented evidence */
    }
  }
  return steps.sort(
    (a, b) => (starts.get(a.id) ?? 0) - (starts.get(b.id) ?? 0),
  );
}
export function addHookScopes(
  model: ExecutionModel,
  options: ReportOptions = {},
  extra: ExecutionStep[] = [],
): void {
  const hooks = [...readHookScopes(options), ...extra];
  const existing = new Set(model.runHooks.map((h) => h.id));
  for (const hook of hooks) {
    if (existing.has(hook.id)) continue;
    const phase =
      hook.phase === "CUCUMBER_BEFORE_ALL"
        ? "BEFORE_TEST_RUN"
        : hook.phase === "CUCUMBER_AFTER_ALL"
          ? "AFTER_TEST_RUN"
          : undefined;
    const matches = phase
      ? model.runHooks.filter(
          (h) =>
            h.phase === phase &&
            ((h.sourceFile === hook.sourceFile &&
              h.sourceLine === hook.sourceLine) ||
              h.scopeName === hook.scopeName) &&
            h.worker === hook.worker,
        )
      : [];
    if (matches.length === 1) {
      const native = matches[0];
      native.calls.push(
        ...hook.calls.filter((c) => !native.calls.some((v) => v.id === c.id)),
      );
      native.assertions.push(
        ...hook.assertions.filter(
          (c) => !native.assertions.some((v) => v.id === c.id),
        ),
      );
      native.text = hook.text;
    } else {
      model.runHooks.push(hook);
      existing.add(hook.id);
    }
    if (hook.captureOmitted) {
      model.summary.omitted += hook.captureOmitted;
      model.warnings.push(
        hook.captureOmitted +
          " hook evidence records omitted by capture limits",
      );
    }
  }
  const all = [
    ...model.scenarios.flatMap((s) => s.attempts.flatMap((a) => a.calls)),
    ...model.runHooks.flatMap((h) => h.calls),
  ];
  model.summary.calls = all.length;
  model.summary.statuses = {};
  for (const c of all) {
    const key = String(c.response.status ?? "No response");
    model.summary.statuses[key] = (model.summary.statuses[key] ?? 0) + 1;
  }
  model.summary.transportErrors = all.filter((c) => c.error).length;
  model.summary.hooks = {};
  for (const h of [
    ...model.scenarios.flatMap((s) =>
      s.attempts.flatMap((a) => a.steps.filter((st) => st.kind === "hook")),
    ),
    ...model.runHooks,
  ])
    model.summary.hooks[h.status] = (model.summary.hooks[h.status] ?? 0) + 1;
  const t = all
    .map((c) => c.elapsed)
    .filter((n): n is number => n !== null && Number.isFinite(n));
  model.summary.timings = {
    count: t.length,
    average: t.length ? t.reduce((a, b) => a + b, 0) / t.length : null,
    min: t.length ? Math.min(...t) : null,
    max: t.length ? Math.max(...t) : null,
    median: percentile(t, 0.5),
    p90: percentile(t, 0.9),
    p95: percentile(t, 0.95),
    p99: percentile(t, 0.99),
  };
  if (model.runHooks.some((h) => h.status === "UNKNOWN"))
    model.warnings.push(
      "A run/worker hook did not complete its callback; captured evidence is retained with UNKNOWN completion. Framework lifecycle errors remain authoritative.",
    );
}
