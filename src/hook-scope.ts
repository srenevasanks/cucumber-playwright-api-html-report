import { evidenceLimit } from "./safety.js";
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
  ownerAttemptId?: string;
  ownerStepId?: string;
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
  close: (error?: unknown, result?: unknown, failed?: boolean) => void;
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
const captureWarnings: Record<string, string> = {
  "assertion-outcome-unavailable":
    "Hook evidence unavailable or omitted; raw warning details withheld.",
  "async-soft-assertion":
    "Asynchronous soft assertion operands unavailable; native execution result retained.",
  "soft-assertion-outcome-unavailable":
    "Soft assertion operands unavailable without a public outcome counter; native execution result retained.",
};
let callbackOrder = 0;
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
  skipped?: (error?: unknown) => boolean,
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
      ownerAttemptId: meta.ownerAttemptId,
      ownerStepId: meta.ownerStepId,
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
    sequence: ++callbackOrder,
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
      scopeId: meta.ownerAttemptId,
      options,
      errorCount,
      attach: (body) => {
        if (!state.active) return;
        bytes += Buffer.byteLength(body);
        if (
          bytes > evidenceLimit(options) ||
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
    close: (error?: unknown, result?: unknown, failed = false) => {
      if (!state.active) return;
      state.active = false;
      payload.completed = Date.now();
      payload.duration = payload.completed - started;
      let controlSkip = false;
      try {
        controlSkip = skipped?.(error) === true;
      } catch {
        /* An unavailable control marker cannot replace the original result. */
      }
      const nativeFailure = payload.records.some(
        (record: any) =>
          record.kind === "assertion" &&
          record.passed === false &&
          record.nativeFailure === true,
      );
      payload.status = nativeFailure
        ? "FAILED"
        : controlSkip
          ? "SKIPPED"
          : failed || error
            ? "FAILED"
            : "PASSED";
      if (
        meta.ownerAttemptId &&
        typeof result === "string" &&
        ["skipped", "pending"].includes(result)
      )
        payload.controlResult = result;
      if (nativeFailure)
        payload.error = "Native soft assertion failure in this callback scope.";
      else if (!controlSkip && (failed || error))
        payload.error = safeError(error, options);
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
          if (result && typeof (result as any).then === "function") {
            // Observe completion without replacing the user's Promise.
            void Promise.resolve(result).then(
              (value) => state.close(undefined, value),
              (error) => state.close(error, undefined, true),
            );
            return result;
          }
          if (!defer) state.close(undefined, result);
          return result;
        } catch (error) {
          state.close(error, undefined, true);
          throw error;
        }
      },
    ),
  );
}
export function closeHookScope(error?: unknown, result?: unknown): void {
  storage.getStore()?.close(error, result);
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
      fn.length === args.length && typeof args.at(-1) === "function"
        ? args.at(-1)
        : undefined;
    return withHookScope(
      meta,
      () => {
        const owner = storage.getStore();
        if (callback)
          args[args.length - 1] = (...values: any[]) => {
            owner?.close(values[0], values[1]);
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
  const steps: ExecutionStep[] & { readWarnings?: string[] } = [];
  steps.readWarnings = [];
  const starts = new Map<string, number>();
  let total = 0;
  for (const name of fs
    .readdirSync(dir)
    .filter((n) => /^[\w-]+\.json$/.test(n) && n !== "options.json")) {
    try {
      const file = path.join(dir, name),
        stat = fs.lstatSync(file);
      total += stat.size;
      if (
        stat.isSymbolicLink() ||
        stat.size > evidenceLimit(options) ||
        total > evidenceLimit(options)
      ) {
        steps.readWarnings.push(
          "Hook snapshot omitted: linked file or configured evidence byte limit",
        );
        continue;
      }
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const v of parsed.schema === "api-report-hook-bundle" &&
      parsed.version === 1 &&
      Array.isArray(parsed.scopes)
        ? parsed.scopes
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
            (["skipped", "pending"].includes(v.controlResult)
              ? " · callback returned " + v.controlResult
              : "") +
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
          ownerAttemptId:
            typeof v.meta.ownerAttemptId === "string"
              ? cleanText(v.meta.ownerAttemptId, options)
              : undefined,
          ownerStepId:
            typeof v.meta.ownerStepId === "string"
              ? cleanText(v.meta.ownerStepId, options)
              : undefined,
          project: v.meta.project
            ? cleanText(String(v.meta.project), options)
            : undefined,
          shard: v.meta.shard
            ? cleanText(String(v.meta.shard), options)
            : undefined,
          started: Number.isFinite(v.started) ? v.started : undefined,
          completed: Number.isFinite(v.completed) ? v.completed : undefined,
          captureStage: ["setup", "using", "teardown"].includes(v.stage)
            ? v.stage
            : undefined,
          captureOrder: Number.isSafeInteger(v.sequence)
            ? v.sequence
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
        step.captureWarnings = Array.isArray(v.captureWarnings)
          ? v.captureWarnings
              .filter(
                (w: unknown) =>
                  typeof w === "string" &&
                  Object.values(captureWarnings).includes(w),
              )
              .slice(0, 20)
          : [];
        for (const value of v.records.slice(0, options.maxRecords ?? 10000)) {
          if (
            !value ||
            value.schema !== "cucumber-playwright-evidence" ||
            value.version !== 1
          )
            continue;
          if (value.kind === "warning") {
            const reason = value.reason ?? value.message;
            const warning =
              (typeof reason === "string" &&
              Object.hasOwn(captureWarnings, reason)
                ? captureWarnings[reason]
                : undefined) ??
              "Hook evidence unavailable or omitted; raw warning details withheld.";
            if (!step.captureWarnings?.includes(warning))
              (step.captureWarnings ??= []).push(warning);
          } else if (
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
        normalizeEvidence(records, assertions, options, !!step.ownerAttemptId);
        starts.set(step.id, Number.isFinite(v.started) ? v.started : 0);
        steps.push(step);
      }
    } catch {
      steps.readWarnings.push(
        "Malformed or interrupted hook snapshot unavailable; no evidence invented",
      );
    }
  }
  return steps.sort(
    (a, b) =>
      (starts.get(a.id) ?? 0) - (starts.get(b.id) ?? 0) ||
      (a.worker === b.worker && a.shard === b.shard
        ? (a.captureOrder ?? 0) - (b.captureOrder ?? 0)
        : 0),
  );
}
export function addHookScopes(
  model: ExecutionModel,
  options: ReportOptions = {},
  extra: ExecutionStep[] = [],
): void {
  const captured = readHookScopes(options) as ExecutionStep[] & {
    readWarnings?: string[];
  };
  model.warnings.push(...(captured.readWarnings ?? []));
  const hooks = [...captured, ...extra];
  const existing = new Set([
    ...model.runHooks.map((h) => h.id),
    ...model.scenarios.flatMap((s) =>
      s.attempts.flatMap((a) => a.steps.map((st) => st.id)),
    ),
  ]);
  const initial = [
    ...model.scenarios.flatMap((s) =>
      s.attempts.flatMap((a) => [...a.calls, ...a.assertions]),
    ),
    ...model.runHooks.flatMap((h) => [...h.calls, ...h.assertions]),
  ];
  let remainingRecords = Math.max(
    0,
    (options.maxRecords ?? 10000) - initial.length,
  );
  let remainingBytes = Math.max(
    0,
    evidenceLimit(options) -
      initial.reduce((n, v) => n + Buffer.byteLength(JSON.stringify(v)), 0),
  );
  for (const hook of hooks) {
    if (existing.has(hook.id)) continue;
    for (const warning of new Set(hook.captureWarnings ?? []))
      model.warnings.push((hook.scopeName ?? hook.phase) + ": " + warning);
    let omitted = 0;
    const retain = (value: unknown) => {
      const bytes = Buffer.byteLength(JSON.stringify(value));
      if (remainingRecords <= 0 || bytes > remainingBytes) {
        omitted++;
        return false;
      }
      remainingRecords--;
      remainingBytes -= bytes;
      return true;
    };
    hook.calls = hook.calls.filter(retain);
    hook.assertions = hook.assertions.filter(retain);
    if (omitted) {
      hook.captureOmitted = (hook.captureOmitted ?? 0) + omitted;
      model.warnings.push(
        omitted + " hook evidence records omitted by combined report limits",
      );
    }
    if (hook.ownerAttemptId && hook.ownerStepId) {
      const attempt = model.scenarios
        .flatMap((s) => s.attempts)
        .find((a) => a.id === hook.ownerAttemptId);
      const index =
        attempt?.steps.findIndex((s) => s.id === hook.ownerStepId) ?? -1;
      if (attempt && index >= 0) {
        const owner = attempt.steps[index];
        hook.text += " · " + (owner.keyword ?? "") + owner.text.slice(0, 512);
        hook.line = owner.line;
        const after = hook.phase === "CUCUMBER_AFTER_STEP";
        let insertion = index + (after ? 1 : 0);
        while (
          after &&
          attempt.steps[insertion]?.ownerStepId === hook.ownerStepId &&
          attempt.steps[insertion]?.phase === "CUCUMBER_AFTER_STEP"
        )
          insertion++;
        attempt.steps.splice(insertion, 0, hook);
        attempt.calls.push(
          ...hook.calls.filter(
            (c) => !attempt.calls.some((v) => v.id === c.id),
          ),
        );
        attempt.assertions.push(
          ...hook.assertions.filter(
            (c) => !attempt.assertions.some((v) => v.id === c.id),
          ),
        );
        existing.add(hook.id);
        if (hook.captureOmitted) model.summary.omitted += hook.captureOmitted;
        continue;
      }
      model.warnings.push(
        "Step hook owner unavailable; evidence retained at run scope without assigning another scenario.",
      );
    }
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
  for (const a of model.scenarios.flatMap((s) => s.attempts)) {
    const unavailable = a.assertions.some(
      (v) => v.callId && !a.calls.some((c) => c.id === v.callId),
    );
    for (const assertion of a.assertions)
      if (assertion.callId && !a.calls.some((c) => c.id === assertion.callId))
        delete assertion.callId;
    if (!unavailable)
      a.warnings = a.warnings.filter(
        (w) =>
          w !==
          "Assertion references unavailable call; shown at step/scenario scope",
      );
  }
  for (const h of model.runHooks)
    for (const a of h.assertions)
      if (a.callId && !h.calls.some((c) => c.id === a.callId)) delete a.callId;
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
    min: t.length ? t.reduce((a, b) => Math.min(a, b), Infinity) : null,
    max: t.length ? t.reduce((a, b) => Math.max(a, b), -Infinity) : null,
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
/** Public Cucumber step-hook parameter establishes exact attempt/step ownership. */
export function wrapStepHook<T extends (...args: any[]) => any>(
  fn: T,
  meta: HookScope,
): T {
  const wrapped = function (this: unknown, ...args: any[]) {
    const owner = args[0];
    return Reflect.apply(
      wrapRunHook(fn, {
        ...meta,
        ownerAttemptId: owner?.testCaseStartedId,
        ownerStepId: owner?.testStepId,
      }),
      this,
      args,
    );
  };
  Object.defineProperty(wrapped, "length", { value: fn.length });
  return wrapped as T;
}
