import type {
  Reporter,
  FullConfig,
  Suite,
  TestCase,
  TestResult,
  TestStep,
  TestError,
  FullResult,
} from "@playwright/test/reporter";
import { exchangeLimit, evidenceLimit, safeURL } from "./safety.js";
import path from "node:path";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { MIME, type HttpEvidence, type AssertionEvidence } from "./capture.js";
import {
  MessageCollector,
  percentile,
  type ExecutionModel,
  type ExecutionStep,
  type Scenario,
  type ReportOptions,
  type Attempt,
} from "./model.js";
import { cleanText, safeError } from "./safety.js";
import { normalizeEvidence } from "./normalize-evidence.js";
import { addHookScopes, readHookScopes } from "./hook-scope.js";
import { projectPrivacy } from "./project-policy.js";
import { mergeHookDirectory } from "./hook-finalize.js";
import { renderReport } from "./render.js";
import { executionIdentity, writeExecutionReport } from "./output.js";
const status = (s: string) =>
  ({
    passed: "PASSED",
    failed: "FAILED",
    timedOut: "FAILED",
    timedout: "FAILED",
    skipped: "SKIPPED",
    interrupted: "UNKNOWN",
  })[s] ?? "UNKNOWN";
const count = (items: string[]) =>
  items.reduce<Record<string, number>>(
    (r, k) => ((r[k] = (r[k] ?? 0) + 1), r),
    {},
  );

type BddMetadata = { uri: string; tags: string[]; line?: number };
export default class ApiPlaywrightReporter implements Reporter {
  private suite?: Suite;
  private start = Date.now();
  private results = new Map<
    string,
    {
      test: TestCase;
      bdd?: BddMetadata;
      attempts: Map<
        number,
        {
          result: TestResult;
          steps: ExecutionStep[];
          calls: HttpEvidence[];
          assertions: AssertionEvidence[];
        }
      >;
    }
  >();
  private errors: string[] = [];
  private omitted = 0;
  private lateFinalizer?: () => void;
  private publicScopeSteps = new Map<string, ExecutionStep[]>();
  private runOutcomes = new Map<
    string,
    {
      status: string;
      error?: string;
      duration: number | null;
      skipNodes?: ExecutionStep[];
      unhandledFailure?: boolean;
    }
  >();
  constructor(private options: ReportOptions = {}) {}
  onBegin(_config: FullConfig, suite: Suite) {
    if (this.lateFinalizer) process.removeListener("exit", this.lateFinalizer);
    this.lateFinalizer = undefined;
    // Titles/diagnostics must obey the same explicitly configured secret policy as capture.
    this.options = projectPrivacy(this.options, _config.projects);
    this.suite = suite;
    this.start = Date.now();
  }
  onError(error: any) {
    this.errors.push(safeError(error, this.options));
  }
  onTestEnd(test: TestCase, result: TestResult) {
    const nativeSteps: TestStep[] = [];
    const visit = (steps: TestStep[]) => {
      for (const st of steps) {
        nativeSteps.push(st);
        visit(st.steps);
      }
    };
    visit(result.steps);
    // Match the native step's own public error. Reusing a caught error in a
    // later step must not change an earlier completed callback's outcome.
    const errorKey = (error: TestError) =>
      createHash("sha256")
        .update(JSON.stringify([error.message, error.stack, error.value]))
        .digest("hex");
    const errorKeys = new Set(result.errors.map(errorKey));
    const failures = new Map<TestStep, TestError>();
    for (const st of [...nativeSteps].reverse()) {
      const error =
        st.error && errorKeys.has(errorKey(st.error)) ? st.error : undefined;
      if (error) failures.set(st, error);
    }
    const meaningful = nativeSteps.filter(
      (st) =>
        ["test.step", "hook", "fixture"].includes(st.category) &&
        !/^(?:Fixture\s+"?|fixture:\s*)?_apiReport/i.test(st.title),
    );
    const stepMap = new Map<TestStep, ExecutionStep>();
    for (const [i, st] of meaningful.entries())
      stepMap.set(st, {
        id: test.id + ":" + result.retry + ":step:" + i,
        text: cleanText(st.title, this.options),
        keyword: "", // Public native titles already include any BDD keyword.
        semantic: "",
        kind: st.category === "test.step" ? "step" : "hook",
        phase:
          st.category === "fixture"
            ? "PLAYWRIGHT_FIXTURE"
            : st.category === "hook"
              ? "PLAYWRIGHT_HOOK"
              : "PLAYWRIGHT_STEP",
        sourceFile: st.location
          ? cleanText(path.basename(st.location.file), this.options)
          : undefined,
        sourceLine: st.location?.line,
        status: st.error ? "FAILED" : st.duration < 0 ? "UNKNOWN" : "PASSED",
        duration: st.duration < 0 ? null : st.duration,
        started:
          st.startTime instanceof Date ? st.startTime.getTime() : undefined,
        error: st.error
          ? safeError(st.error, this.options)
          : st.duration < 0
            ? "Callback did not complete. The owning native step/test retains its actual outcome."
            : undefined,
        calls: [],
        assertions: [],
        attachments: [],
      });
    for (const [native, step] of stepMap) {
      let parent = native.parent;
      while (parent && !stepMap.has(parent)) parent = parent.parent;
      if (parent) step.parentId = stepMap.get(parent)!.id;
    }
    // The SDK reports skip control on hook containers as a step error, while
    // omitting it from actual result.errors. Keep that public distinction.
    if (test.expectedStatus === "skipped")
      for (const [native, step] of stepMap)
        if (
          step.kind === "hook" &&
          !failures.has(native) &&
          /^Error: Test is skipped:/.test(native.error?.message ?? "") &&
          !result.errors.some(
            (error) =>
              error.message === native.error?.message &&
              error.stack === native.error?.stack,
          )
        ) {
          step.status = "SKIPPED";
          step.error = undefined;
        }
    const root: ExecutionStep = {
      id: test.id + ":" + result.retry + ":body",
      text:
        result.status === "interrupted"
          ? "Execution interrupted (native runner)"
          : result.status === "timedOut"
            ? "Execution timed out (native runner)"
            : "Test body (no public named-step association)",
      keyword: "",
      semantic: "",
      kind: "step",
      phase: "TEST_BODY",
      status: status(result.status),
      duration: result.duration,
      error:
        result.status === "interrupted"
          ? "The native runner reported an interrupted execution."
          : result.status === "timedOut"
            ? "The native runner reported an execution timeout."
            : result.errors.length
              ? result.errors.map((e) => safeError(e, this.options)).join("\n")
              : undefined,
      calls: [],
      assertions: [],
      attachments: [],
    };
    const publicSpans = new Map<TestStep, ExecutionStep>();
    for (const [index, native] of nativeSteps.entries())
      if (
        ["expect", "pw:api"].includes(native.category) &&
        !(() => {
          for (let p = native.parent; p; p = p.parent)
            if (/_apiReportEvidence/.test(p.title)) return true;
          return false;
        })()
      ) {
        const title = cleanText(native.title, this.options).replace(
          /(?:https?:\/\/|\/)[^\s"']+/g,
          (url) => safeURL(url, this.options).url,
        );
        publicSpans.set(native, {
          id: test.id + ":" + result.retry + ":public:" + index,
          text: title,
          keyword: "",
          semantic: "",
          kind: "step",
          phase:
            native.category === "expect"
              ? "NATIVE_ASSERTION_SPAN"
              : "NATIVE_API_SPAN",
          status: native.error
            ? "FAILED"
            : native.duration < 0
              ? "UNKNOWN"
              : "PASSED",
          duration: native.duration < 0 ? null : native.duration,
          started:
            native.startTime instanceof Date
              ? native.startTime.getTime()
              : undefined,
          error: native.error
            ? safeError(native.error, this.options)
            : undefined,
          sourceFile: native.location
            ? cleanText(path.basename(native.location.file), this.options)
            : undefined,
          sourceLine: native.location?.line,
          calls: [],
          assertions: [],
          attachments: [],
        });
      }
    for (const [native, span] of publicSpans) {
      let parent = native.parent;
      while (parent && !publicSpans.has(parent) && !stepMap.has(parent))
        parent = parent.parent;
      const owner = parent
        ? (publicSpans.get(parent) ?? stepMap.get(parent)!)
        : root;
      span.parentId = owner.id;
      (owner.substeps ??= []).push(span);
    }
    const rememberPublic = (id: string, owner: ExecutionStep) => {
      if (!owner.substeps?.length) return;
      const known = this.publicScopeSteps.get(id) ?? [];
      for (const span of owner.substeps) {
        span.parentId = id;
        if (!known.some((s) => s.id === span.id)) known.push(span);
      }
      this.publicScopeSteps.set(id, known);
      delete owner.substeps;
    };
    const workerCandidates = readHookScopes(this.options).filter(
      (h) =>
        h.phase === "WORKER_FIXTURE" && h.worker === String(result.workerIndex),
    );
    for (const [native, owner] of stepMap)
      if (native.category === "fixture" && owner.substeps?.length) {
        const name = native.title
          .replace(/^fixture:\s*/, "")
          .replace(/^Fixture "([^"]+)"$/, "$1");
        const candidates = workerCandidates.filter(
          (h) => h.scopeName === "Fixture " + name,
        );
        if (candidates.length === 1) rememberPublic(candidates[0].id, owner);
      }
    const ownerByName = new Map<string, ExecutionStep>();
    const workerHooks = (
      nativeSteps.some((s) => s.category === "fixture" && s.error)
        ? readHookScopes(this.options)
        : []
    ).filter(
      (h) =>
        h.phase === "WORKER_FIXTURE" && h.worker === String(result.workerIndex),
    );
    for (const st of nativeSteps.filter(
      (s) => s.category === "fixture" && s.error,
    )) {
      // Public fixture titles differ between supported runner versions.
      const name = st.title
        .replace(/^fixture:\s*/, "")
        .replace(/^Fixture "([^"]+)"$/, "$1");
      const candidates = workerHooks.filter(
        (h) => h.scopeName === "Fixture " + name,
      );
      if (candidates.length === 1) {
        const skipNodes: ExecutionStep[] = [];
        if (candidates[0].status === "SKIPPED")
          for (
            let ancestor: TestStep | undefined = st;
            ancestor;
            ancestor = ancestor.parent
          ) {
            const node = stepMap.get(ancestor);
            if (
              node &&
              ancestor.error?.message === st.error?.message &&
              ancestor.error?.stack === st.error?.stack
            )
              skipNodes.push(node);
          }
        if (!this.runOutcomes.get(candidates[0].id)?.unhandledFailure)
          this.runOutcomes.set(candidates[0].id, {
            status: failures.has(st)
              ? "FAILED"
              : candidates[0].status === "SKIPPED"
                ? "SKIPPED"
                : "FAILED",
            error: safeError(failures.get(st) ?? st.error!, this.options),
            duration: st.duration,
            skipNodes,
            unhandledFailure: failures.has(st),
          });
      }
    }
    for (const st of nativeSteps) {
      let parent: TestStep | undefined = st;
      while (parent && !stepMap.has(parent)) parent = parent.parent;
      const owner = parent ? stepMap.get(parent)! : root;
      for (const att of st.attachments ?? []) ownerByName.set(att.name, owner);
    }
    for (const att of result.attachments)
      if (att.contentType === "application/vnd.api-report-callback-hook+json")
        try {
          const body =
            att.body ??
            (att.path && fs.statSync(att.path).size <= 1024
              ? fs.readFileSync(att.path)
              : undefined);
          const value =
            body && body.length <= 1024 && JSON.parse(body.toString());
          const owner = ownerByName.get(
            typeof value?.owner === "string" ? value.owner : att.name,
          );
          if (
            owner &&
            typeof value?.phase === "string" &&
            /^(BDD_(BEFORE|AFTER)(_STEP)?|BEFORE_EACH|AFTER_EACH|PLAYWRIGHT_FIXTURE)$/.test(
              value.phase,
            )
          ) {
            owner.kind = "hook";
            owner.phase = value.phase;
            const native = [...stepMap].find(([, step]) => step === owner)?.[0];
            if (
              value.status === "SKIPPED" &&
              native &&
              !failures.has(native) &&
              (typeof value.owner === "string" ||
                value.phase === "PLAYWRIGHT_FIXTURE")
            ) {
              owner.status = "SKIPPED";
              owner.error = undefined;
              for (
                let ancestor = native?.parent;
                ancestor;
                ancestor = ancestor.parent
              ) {
                const step = stepMap.get(ancestor);
                if (
                  step &&
                  native?.error &&
                  ancestor.error &&
                  ancestor.error.message === native.error.message &&
                  ancestor.error.stack === native.error.stack
                ) {
                  step.status = "SKIPPED";
                  step.error = undefined;
                }
              }
            }
          } else
            this.errors.push(
              "Hook owner unavailable; native step association retained.",
            );
        } catch {
          this.errors.push("Hook metadata unavailable.");
        }
    for (const att of result.attachments)
      if (att.contentType === "application/vnd.api-report-scope+json")
        try {
          const body =
            att.body ??
            (att.path && fs.statSync(att.path).size < 1024
              ? fs.readFileSync(att.path)
              : undefined);
          const value = body && JSON.parse(body.toString());
          const owner = ownerByName.get(att.name);
          if (typeof value?.id === "string" && owner?.kind === "hook") {
            rememberPublic("run:" + value.id, owner);
            const skipNodes = [owner];
            const original = [...stepMap].find(
              ([, step]) => step === owner,
            )?.[0];
            for (
              let ancestor = original?.parent;
              ancestor;
              ancestor = ancestor.parent
            ) {
              const step = stepMap.get(ancestor);
              if (
                step &&
                original?.error &&
                ancestor.error &&
                ancestor.error.message === original.error.message &&
                ancestor.error.stack === original.error.stack
              )
                skipNodes.push(step);
            }
            this.runOutcomes.set("run:" + value.id, {
              status: owner.status,
              error: owner.error,
              duration: owner.duration,
              skipNodes,
              unhandledFailure: original ? failures.has(original) : false,
            });
          }
        } catch {
          /* invalid scope marker cannot establish ownership */
        }
    const evidenceOptions = {
      ...this.options,
      ...test.parent.project?.()?.metadata?.apiReport,
      secretValues: this.options.secretValues,
      sensitiveKeys: this.options.sensitiveKeys,
    };
    const records = new Map<string, { value: any; owner: ExecutionStep }>();
    const assertionRecords: { value: any; owner: ExecutionStep }[] = [];
    let bytes = 0;
    for (const att of result.attachments) {
      if (att.contentType !== MIME) continue;
      let payload = att.body;
      // Blob/merge replay supplies public attachment paths instead of in-memory bodies.
      if (!payload && att.path) {
        try {
          if (fs.statSync(att.path).size <= exchangeLimit(evidenceOptions))
            payload = fs.readFileSync(att.path);
        } catch {
          this.errors.push("API attachment unavailable during replay");
        }
      }
      if (!payload) continue;
      if (
        payload.length > exchangeLimit(evidenceOptions) ||
        bytes + payload.length > evidenceLimit(this.options)
      ) {
        this.omitted++;
        continue;
      }
      bytes += payload.length;
      try {
        const v = JSON.parse(payload.toString());
        if (v.schema !== "cucumber-playwright-evidence" || v.version !== 1)
          continue;
        const owner = ownerByName.get(att.name) ?? root;
        if (
          v.kind === "http" &&
          typeof v.id === "string" &&
          typeof v.method === "string" &&
          typeof v.url === "string" &&
          v.request &&
          v.response &&
          Number.isFinite(v.order) &&
          (v.response.status === null || Number.isInteger(v.response.status)) &&
          (v.elapsed === null || Number.isFinite(v.elapsed))
        ) {
          const previous = records.get(v.id);
          if (!previous && records.size >= (this.options.maxRecords ?? 10000)) {
            this.omitted++;
            continue;
          }
          if (!previous || v.phase === "complete")
            records.set(v.id, { value: v, owner });
        } else if (
          v.kind === "assertion" &&
          typeof v.id === "string" &&
          typeof v.passed === "boolean"
        ) {
          if (assertionRecords.length >= (this.options.maxRecords ?? 10000)) {
            this.omitted++;
            continue;
          }
          if (!assertionRecords.some((r) => r.value.id === v.id))
            assertionRecords.push({ value: v, owner });
        } else if (v.kind === "capture-warning" || v.kind === "warning")
          this.errors.push(
            v.reason === "async-soft-assertion"
              ? "Asynchronous soft matcher operands are unavailable; native errors are retained."
              : v.reason === "soft-assertion-outcome-unavailable"
                ? "Soft matcher outcome unavailable in this execution scope; native errors are retained."
                : "Capture limits or an unavailable request omitted evidence",
          );
      } catch {
        this.errors.push("Malformed API evidence omitted");
      }
    }
    const { calls, assertions } = normalizeEvidence(
      records,
      assertionRecords,
      evidenceOptions,
    );
    for (const [native, step] of stepMap)
      if (step.assertions.some((a) => a.nativeFailure === true)) {
        step.status = "FAILED";
        step.error = "Native soft assertion failure in this execution scope.";
        for (let parent = native.parent; parent; parent = parent.parent) {
          const ancestor = stepMap.get(parent);
          if (ancestor && parent.error) {
            ancestor.status = "FAILED";
            ancestor.error = step.error;
          }
        }
      }
    if (
      root.error &&
      !root.calls.length &&
      !root.assertions.length &&
      !["interrupted", "timedOut"].includes(result.status)
    ) {
      root.text = "Test / attempt error (no public named-step association)";
      root.phase = "TEST_ERROR";
    }
    const steps = [
      ...stepMap.values(),
      ...(root.calls.length ||
      root.assertions.length ||
      root.error ||
      !stepMap.size
        ? [root]
        : []),
    ];
    const row: {
      test: TestCase;
      attempts: Map<number, any>;
      bdd?: BddMetadata;
    } = this.results.get(test.id) ?? { test, attempts: new Map() };
    const meta = result.attachments.find(
      (a) => a.contentType === "application/vnd.api-report-bdd+json",
    );
    if (meta)
      try {
        const payload =
          meta.body ??
          (meta.path && fs.statSync(meta.path).size <= 16384
            ? fs.readFileSync(meta.path)
            : undefined);
        const v = payload && JSON.parse(payload.toString());
        if (v && typeof v.uri === "string" && Array.isArray(v.tags))
          row.bdd = {
            uri: cleanText(v.uri, this.options),
            line: Number.isInteger(v.line) && v.line > 0 ? v.line : undefined,
            tags: v.tags
              .slice(0, 100)
              .filter((t: unknown) => typeof t === "string")
              .map((t: string) => cleanText(t, this.options)),
          };
      } catch {
        this.errors.push("BDD metadata unavailable");
      }
    row.attempts.set(result.retry, { result, steps, calls, assertions });
    this.results.set(test.id, row);
  }
  onEnd(result: FullResult) {
    if (
      result.startTime instanceof Date &&
      Number.isFinite(result.startTime.getTime())
    )
      this.start = result.startTime.getTime();
    // Start from the common schema defaults, never fabricate Cucumber envelopes.
    const model: ExecutionModel = new MessageCollector(this.options).finish();
    model.adapter = "playwright";
    model.warnings = [
      "Native Playwright suite/step metadata; Gherkin metadata is unavailable unless supplied by the BDD runner.",
      "Evidence follows public test, hook and worker scopes. Unscoped work or work after its scope closes is omitted; no later-test association is inferred.",
      ...new Set(this.errors.slice(0, 200)),
      ...(this.omitted
        ? ["Evidence omitted by attachment or record limits: " + this.omitted]
        : []),
    ];
    if (result.status === "timedout")
      model.warnings.push(
        "The native runner reported a run timeout. Callback completion remains UNKNOWN where no public hook result is available.",
      );
    if (result.status === "interrupted")
      model.warnings.push(
        "The native runner reported an interrupted run. Available evidence is retained without inferring callback completion.",
      );
    model.run = {
      nativeStatus: result.status,
      success: result.status === "passed",
      status: status(result.status),
      started: this.start,
      duration: result.duration,
    };
    model.scenarios = [];
    model.features = [];
    model.runHooks = [];
    for (const { test, attempts: rows, bdd } of this.results.values()) {
      if (bdd) model.adapter = "playwright-bdd";
      const file = bdd?.uri ?? test.location.file,
        featureId = createHash("sha256")
          .update(file)
          .digest("hex")
          .slice(0, 20);
      const attempts: Attempt[] = [...rows.entries()]
        .sort(([a], [b]) => a - b)
        .map(([number, { result: r, steps, calls, assertions }]) => ({
          id: test.id + ":" + number,
          number,
          worker: String(r.workerIndex),
          status: status(r.status),
          nativeStatus: r.status,
          duration: r.duration,
          started: r.startTime.getTime(),
          complete: true,
          willRetry: rows.has(number + 1),
          steps,
          calls,
          assertions,
          warnings: [],
        }));
      const latest = attempts.at(-1)!;
      const expectedFailure = test.expectedStatus === "failed";
      const rawStatus = rows.get(latest.number)!.result.status;
      const nativeOutcome =
        typeof test.outcome === "function" ? test.outcome() : undefined;
      const projectName = test.parent.project?.()?.name;
      const outcomeStatus =
        latest.status === "UNKNOWN"
          ? "UNKNOWN"
          : nativeOutcome === "skipped"
            ? "SKIPPED"
            : nativeOutcome === "unexpected"
              ? "FAILED"
              : nativeOutcome === "expected" || nativeOutcome === "flaky"
                ? "PASSED"
                : expectedFailure && rawStatus === "failed"
                  ? "PASSED"
                  : expectedFailure && rawStatus === "passed"
                    ? "FAILED"
                    : latest.status;
      const s: Scenario = {
        id: test.id,
        name: cleanText(test.title, this.options),
        description:
          (projectName
            ? "Native project: " + cleanText(projectName, this.options) + ". "
            : "") +
          (expectedFailure
            ? "Native expected status: failed. Actual attempt status: " +
              rawStatus +
              ". Assertion evidence retains its real PASS/FAIL result."
            : ""),
        featureId,
        file: cleanText(path.basename(file), this.options),
        line: bdd ? bdd.line : test.location.line,
        tags: (bdd?.tags ?? test.tags ?? []).map((v) =>
          cleanText(v, this.options),
        ),
        status: outcomeStatus,
        retried: attempts.length > 1,
        attempts,
      };
      model.scenarios.push(s);
      let featureTitle = path.basename(file);
      if (bdd)
        for (
          let parent: Suite | undefined = test.parent;
          parent;
          parent = parent.parent
        )
          if (parent.type === "describe") featureTitle = parent.title;
      if (!model.features.some((f) => f.id === featureId))
        model.features.push({
          id: featureId,
          name: cleanText(featureTitle, this.options),
          description: "Native framework suite/file",
          tags: [],
          file: cleanText(path.basename(file), this.options),
          duration: 0,
          scenarios: 0,
          outcomes: {},
        });
    }
    for (const test of this.suite?.allTests() ?? [])
      if (!this.results.has(test.id)) {
        const featureId = createHash("sha256")
          .update(test.location.file)
          .digest("hex")
          .slice(0, 20);
        model.scenarios.push({
          id: test.id,
          name: cleanText(test.title, this.options),
          description: "",
          featureId,
          file: cleanText(path.basename(test.location.file), this.options),
          tags: [],
          status: "UNKNOWN",
          retried: false,
          attempts: [],
        });
        if (!model.features.some((f) => f.id === featureId))
          model.features.push({
            id: featureId,
            name: cleanText(path.basename(test.location.file), this.options),
            description: "Test did not produce an attempt",
            tags: [],
            file: cleanText(path.basename(test.location.file), this.options),
            duration: 0,
            scenarios: 0,
            outcomes: {},
          });
      }
    const aa = model.scenarios.flatMap((s) => s.attempts),
      calls = aa.flatMap((a) => a.calls),
      timings = calls
        .map((c) => c.elapsed)
        .filter(
          (n): n is number => typeof n === "number" && Number.isFinite(n),
        );
    model.summary = {
      outcomes: count(model.scenarios.map((s) => s.status)),
      attempts: aa.length,
      steps: count(
        aa.flatMap((a) =>
          a.steps.filter((s) => s.kind === "step").map((s) => s.status),
        ),
      ),
      hooks: count(
        aa.flatMap((a) =>
          a.steps.filter((s) => s.kind === "hook").map((s) => s.status),
        ),
      ),
      calls: calls.length,
      omitted: this.omitted,
      statuses: count(
        calls.map((c) => String(c.response.status ?? "No response")),
      ),
      transportErrors: calls.filter((c) => c.error).length,
      timings: {
        count: timings.length,
        average: timings.length
          ? timings.reduce((a, b) => a + b, 0) / timings.length
          : null,
        min: timings.length
          ? timings.reduce((a, b) => Math.min(a, b), Infinity)
          : null,
        max: timings.length
          ? timings.reduce((a, b) => Math.max(a, b), -Infinity)
          : null,
        median: percentile(timings, 0.5),
        p90: percentile(timings, 0.9),
        p95: percentile(timings, 0.95),
        p99: percentile(timings, 0.99),
      },
    };
    const mergeDirectory = mergeHookDirectory();
    const baseWarnings = [...model.warnings];
    const refreshHooks = () => {
      model.runHooks = [];
      model.warnings = [...baseWarnings];
      model.summary.omitted = this.omitted;
      addHookScopes(
        model,
        this.options,
        mergeDirectory ? readHookScopes(this.options, mergeDirectory) : [],
      );
      for (const hook of model.runHooks) {
        const native = this.runOutcomes.get(hook.id);
        if (this.publicScopeSteps.has(hook.id))
          hook.substeps = this.publicScopeSteps.get(hook.id);
        if (hook.assertions.some((a) => a.nativeFailure === true)) {
          hook.status = "FAILED";
          hook.error = native?.unhandledFailure
            ? native.error
            : "Native soft assertion failure in this callback scope.";
          for (const step of native?.skipNodes ?? []) {
            step.status = "FAILED";
            step.error = hook.error;
          }
          continue;
        }
        if (hook.status === "SKIPPED" && !native?.unhandledFailure) {
          for (const step of native?.skipNodes ?? []) {
            step.status = "SKIPPED";
            step.error = undefined;
          }
          hook.error = undefined;
          continue;
        }
        if (
          native &&
          (native.unhandledFailure ||
            native.error ||
            hook.status === "UNKNOWN" ||
            (hook.status === "FAILED" && native.status === "SKIPPED"))
        ) {
          hook.status = native.status;
          hook.error = native.error;
          hook.duration = native.duration;
        }
      }
      model.summary.hooks = count([
        ...aa.flatMap((a) =>
          a.steps.filter((s) => s.kind === "hook").map((s) => s.status),
        ),
        ...model.runHooks.map((h) => h.status),
      ]);
      if (!model.runHooks.some((h) => h.status === "UNKNOWN"))
        model.warnings = model.warnings.filter(
          (w) => !w.startsWith("A run/worker hook did not complete"),
        );
    };
    refreshHooks();
    for (const f of model.features) {
      const ss = model.scenarios.filter((s) => s.featureId === f.id);
      f.scenarios = ss.length;
      f.duration = ss.reduce(
        (n, s) => n + s.attempts.reduce((n, a) => n + a.duration, 0),
        0,
      );
      f.outcomes = count(ss.map((s) => s.status));
    }
    if (model.features.some((f) => /\.feature\./.test(f.file)))
      model.adapter = "playwright-bdd";
    model.title = cleanText(
      this.options.title ??
        (model.adapter === "playwright-bdd"
          ? "Playwright-BDD API Report"
          : "Playwright API Report"),
      this.options,
    );
    const identity = executionIdentity(
      null,
      "Native Playwright Reporter API",
      new Date(this.start),
    );
    model.execution = identity;
    const filename = writeExecutionReport(
      this.options.outputDirectory ?? "reports",
      identity,
      () => renderReport(model),
      true,
    );
    if (
      process.env.API_REPORT_HOOK_RUN &&
      ["timedout", "interrupted"].includes(result.status)
    ) {
      const target = path.join(
        this.options.outputDirectory ?? "reports",
        filename,
      );
      let warned = false;
      this.lateFinalizer = () => {
        try {
          refreshHooks();
          if (fs.lstatSync(target).isSymbolicLink())
            throw Error("Linked report refused");
          fs.writeFileSync(target, renderReport(model));
        } catch {
          if (!warned) {
            warned = true;
            process.stderr.write(
              "[api-report] Final cleanup evidence refresh unavailable; original runner outcome retained.\n",
            );
          }
        }
      };
      // A timed-out native task can begin cleanup after onEnd/onExit. Refresh the
      // same HTML once more at process exit; no second execution report is made.
      process.once("exit", this.lateFinalizer);
    }
  }
  async onExit(): Promise<void> {
    this.lateFinalizer?.();
  }
  printsToStdio() {
    return false;
  }
}
