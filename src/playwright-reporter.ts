import type {
  Reporter,
  FullConfig,
  Suite,
  TestCase,
  TestResult,
  TestStep,
  FullResult,
} from "@playwright/test/reporter";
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
import {
  cleanText,
  structured,
  safeError,
  safeURL,
  headers,
} from "./safety.js";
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
const normalizedHeaders = (value: unknown, options: ReportOptions) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? headers(
        Object.fromEntries(
          Object.entries(value)
            .slice(0, 100)
            .filter(([, v]) => typeof v === "string"),
        ),
        options,
      )
    : "Unavailable or omitted";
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
  constructor(private options: ReportOptions = {}) {}
  onBegin(_config: FullConfig, suite: Suite) {
    // Titles/diagnostics must obey the same explicitly configured secret policy as capture.
    const policies = (_config.projects ?? []).map(
      (p) => (p.metadata as any)?.apiReport ?? {},
    );
    this.options = {
      ...this.options,
      secretValues: [
        ...(this.options.secretValues ?? []),
        ...policies.flatMap((p) =>
          Array.isArray(p.secretValues)
            ? p.secretValues.filter((v: unknown) => typeof v === "string")
            : [],
        ),
      ],
      sensitiveKeys: [
        ...(this.options.sensitiveKeys ?? []),
        ...policies.flatMap((p) =>
          Array.isArray(p.sensitiveKeys)
            ? p.sensitiveKeys.filter((v: unknown) => typeof v === "string")
            : [],
        ),
      ],
    };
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
    const meaningful = nativeSteps.filter((st) =>
      ["test.step", "hook"].includes(st.category),
    );
    const stepMap = new Map<TestStep, ExecutionStep>();
    for (const [i, st] of meaningful.entries())
      stepMap.set(st, {
        id: test.id + ":" + result.retry + ":step:" + i,
        text: cleanText(st.title, this.options),
        keyword: "", // Public native titles already include any BDD keyword.
        semantic: "",
        kind: st.category === "hook" ? "hook" : "step",
        phase: st.category === "hook" ? "PLAYWRIGHT_HOOK" : "PLAYWRIGHT_STEP",
        sourceFile: st.location
          ? cleanText(path.basename(st.location.file), this.options)
          : undefined,
        sourceLine: st.location?.line,
        status: st.error ? "FAILED" : "PASSED",
        duration: st.duration,
        error: st.error ? safeError(st.error, this.options) : undefined,
        calls: [],
        assertions: [],
        attachments: [],
      });
    const root: ExecutionStep = {
      id: test.id + ":" + result.retry + ":body",
      text: "Test body (no public named-step association)",
      keyword: "",
      semantic: "",
      kind: "step",
      phase: "TEST_BODY",
      status: status(result.status),
      duration: result.duration,
      error: result.errors.length
        ? result.errors.map((e) => safeError(e, this.options)).join("\n")
        : undefined,
      calls: [],
      assertions: [],
      attachments: [],
    };
    const ownerByName = new Map<string, ExecutionStep>();
    for (const st of nativeSteps) {
      let parent: TestStep | undefined = st;
      while (parent && !stepMap.has(parent)) parent = parent.parent;
      const owner = parent ? stepMap.get(parent)! : root;
      for (const att of st.attachments ?? []) ownerByName.set(att.name, owner);
    }
    const records = new Map<string, { value: any; owner: ExecutionStep }>();
    const assertionRecords: { value: any; owner: ExecutionStep }[] = [];
    let bytes = 0;
    for (const att of result.attachments) {
      if (att.contentType !== MIME) continue;
      let payload = att.body;
      // Blob/merge replay supplies public attachment paths instead of in-memory bodies.
      if (!payload && att.path) {
        try {
          if (fs.statSync(att.path).size <= 65536)
            payload = fs.readFileSync(att.path);
        } catch {
          this.errors.push("API attachment unavailable during replay");
        }
      }
      if (!payload) continue;
      if (
        payload.length > 65536 ||
        bytes + payload.length >
          (this.options.maxEvidenceBytes ?? 16 * 1024 * 1024)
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
            "Capture limits or an unavailable request omitted evidence",
          );
      } catch {
        this.errors.push("Malformed API evidence omitted");
      }
    }
    const calls = [...records.values()]
      .slice(0, this.options.maxRecords ?? 10000)
      .map(({ value, owner }) => {
        const normalizedBody = (input: any) => ({
          state: cleanText(
            typeof input?.state === "string" ? input.state : "unavailable",
            this.options,
          ),
          value:
            typeof input?.value === "string" && !this.options.textBodies
              ? "[OMITTED: text policy]"
              : input?.value === undefined
                ? undefined
                : structured(input.value, this.options),
          bytes: typeof input?.bytes === "number" ? input.bytes : undefined,
        });
        const c: HttpEvidence = {
          schema: "cucumber-playwright-evidence",
          version: 1,
          kind: "http",
          id: cleanText(value.id, this.options),
          phase: value.phase === "complete" ? "complete" : "started",
          order: value.order,
          started: Number.isFinite(value.started) ? value.started : 0,
          elapsed: value.elapsed,
          method: cleanText(value.method, this.options)
            .replace(/[^A-Z]/g, "")
            .slice(0, 16),
          ...safeURL(value.url, this.options),
          request: {
            source: cleanText(
              String(value.request.source ?? "Unavailable"),
              this.options,
            ),
            headers: normalizedHeaders(value.request.headers, this.options),
            body: normalizedBody(value.request.body),
            params: structured(value.request.params, this.options),
            encoding: [
              "json",
              "text",
              "form",
              "binary",
              "multipart",
              "none",
            ].includes(value.request.encoding)
              ? value.request.encoding
              : undefined,
            bodyPresent:
              typeof value.request.bodyPresent === "boolean"
                ? value.request.bodyPresent
                : undefined,
            maxRedirects:
              Number.isInteger(value.request.maxRedirects) &&
              value.request.maxRedirects >= 0
                ? value.request.maxRedirects
                : undefined,
          },
          response: {
            status: value.response.status,
            headers: normalizedHeaders(value.response.headers, this.options),
            body: normalizedBody(value.response.body),
          },
          error: value.error
            ? "Request threw without a returned APIResponse. Raw details omitted."
            : undefined,
          warnings: Array.isArray(value.warnings)
            ? value.warnings
                .slice(0, 16)
                .map((w: unknown) => cleanText(String(w), this.options))
            : [],
        };
        owner.calls.push(c);
        return c;
      });
    const assertions = assertionRecords.map(({ value, owner }) => {
      const v: AssertionEvidence = {
        schema: "cucumber-playwright-evidence",
        version: 1,
        kind: "assertion",
        id: cleanText(value.id, this.options),
        callId:
          typeof value.callId === "string"
            ? cleanText(value.callId, this.options)
            : undefined,
        passed: value.passed,
        description: cleanText(
          String(value.description ?? "Assertion"),
          this.options,
        ),
        subject: cleanText(
          String(value.subject ?? "unspecified"),
          this.options,
        ),
        expected: structured(
          value.expected,
          this.options,
          String(value.subject ?? ""),
        ),
        actual: structured(
          value.actual,
          this.options,
          String(value.subject ?? ""),
        ),
      };
      if (v.callId && !calls.some((c) => c.id === v.callId)) delete v.callId;
      owner.assertions.push(v);
      return v;
    });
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
      "Native capture uses the live public TestInfo callback scope. Global work without that scope and work after its test ends are unavailable; no later-test association is inferred.",
      ...new Set(this.errors.slice(0, 200)),
      ...(this.omitted
        ? ["Evidence omitted by attachment or record limits: " + this.omitted]
        : []),
    ];
    model.run = {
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
        min: timings.length ? Math.min(...timings) : null,
        max: timings.length ? Math.max(...timings) : null,
        median: percentile(timings, 0.5),
        p90: percentile(timings, 0.9),
        p95: percentile(timings, 0.95),
        p99: percentile(timings, 0.99),
      },
    };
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
    writeExecutionReport(
      this.options.outputDirectory ?? "reports",
      identity,
      () => renderReport(model),
      true,
    );
  }
  printsToStdio() {
    return false;
  }
}
