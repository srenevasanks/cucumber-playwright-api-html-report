import { headerEntries } from "./safety.js";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  getWorstTestStepResult,
  TestStepResultStatus,
  type Envelope,
  type GherkinDocument,
  type Pickle,
  type TestCase,
  type TestCaseStarted,
  type TestCaseFinished,
  type TestStepResult,
  type Hook,
  type Step,
  type Scenario as AstScenario,
  type StepDefinition,
  type TestRunHookStarted,
} from "@cucumber/messages";
import { MIME, type HttpEvidence, type AssertionEvidence } from "./capture.js";
import {
  cleanText,
  sensitive,
  safeError,
  structured,
  headers,
  safeURL,
  body,
  normalizeBody,
  exchangeLimit,
  evidenceLimit,
  type CaptureOptions,
} from "./safety.js";
export interface ReportOptions extends CaptureOptions {
  automaticCapture?: boolean;
  title?: string;
  outputDirectory?: string;
  effectiveTagExpression?: string | null;
  tagExpressionSource?: string;
  diagnosticErrorMessages?: boolean;
  project?: string;
  environment?: string;
  maxEvidenceBytes?: number;
  maxRecords?: number;
  screenshots?: boolean;
  textAttachments?: boolean;
  maxAttachmentBytes?: number;
  externalArtifacts?: boolean;
}
export interface EvidenceAttachment {
  type: string;
  state: string;
  text?: unknown;
  image?: string;
  externalName?: string;
}
export interface ExecutionStep {
  id: string;
  text: string;
  keyword: string;
  semantic: string;
  kind: "step" | "hook";
  phase: string;
  line?: number;
  sourceFile?: string;
  sourceLine?: number;
  worker?: string;
  scopeName?: string;
  captureStage?: string;
  captureOrder?: number;
  captureWarnings?: string[];
  ownerAttemptId?: string;
  ownerStepId?: string;
  captureOmitted?: number;
  shard?: string;
  started?: number;
  completed?: number;
  parentId?: string;
  substeps?: ExecutionStep[];
  project?: string;
  status: string;
  duration: number | null;
  error?: string;
  skipReason?: string;
  skipContext?: string;
  argument?: unknown;
  calls: HttpEvidence[];
  assertions: AssertionEvidence[];
  attachments: EvidenceAttachment[];
}
export interface Attempt {
  nativeStatus?: string;
  completed?: number | null;
  id: string;
  number: number;
  worker: string;
  status: string;
  duration: number;
  started: number | null;
  complete: boolean;
  willRetry: boolean;
  steps: ExecutionStep[];
  calls: HttpEvidence[];
  assertions: AssertionEvidence[];
  warnings: string[];
}
export interface Scenario {
  id: string;
  name: string;
  description: string;
  featureId: string;
  rule?: string;
  outline?: string;
  example?: unknown;
  line?: number;
  file: string;
  tags: string[];
  status: string;
  retried: boolean;
  attempts: Attempt[];
}
export interface Feature {
  id: string;
  name: string;
  description: string;
  tags: string[];
  file: string;
  line?: number;
  duration: number;
  scenarios: number;
  outcomes: Record<string, number>;
}
export interface ExecutionModel {
  schema: "cucumber-playwright-api-html-report";
  version: 1;
  adapter: "cucumber" | "playwright" | "playwright-bdd";
  title: string;
  execution?: import("./output.js").ExecutionIdentity;
  project: string;
  environment: string;
  generated: string;
  run: {
    nativeStatus?: string;
    status: string;
    success: boolean | null;
    started: number | null;
    duration: number | null;
  };
  features: Feature[];
  scenarios: Scenario[];
  runHooks: ExecutionStep[];
  warnings: string[];
  summary: {
    outcomes: Record<string, number>;
    attempts: number;
    steps: Record<string, number>;
    hooks: Record<string, number>;
    calls: number;
    omitted: number;
    statuses: Record<string, number>;
    transportErrors: number;
    timings: {
      count: number;
      average: number | null;
      min: number | null;
      max: number | null;
      median: number | null;
      p90: number | null;
      p95: number | null;
      p99: number | null;
    };
  };
}
interface RawAttempt {
  start: TestCaseStarted;
  finish?: TestCaseFinished;
  results: Map<string, TestStepResult>;
  stepStarts: Map<string, number>;
  stepEnds: Map<string, number>;
  attachments: NonNullable<Envelope["attachment"]>[];
}
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b),
    i = (s.length - 1) * p,
    lo = Math.floor(i);
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo);
}
function count(values: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}
function timestamp(
  v: { seconds: number; nanos: number } | undefined,
): number | null {
  return v &&
    Number.isFinite(v.seconds) &&
    Number.isFinite(v.nanos) &&
    v.nanos >= 0 &&
    v.nanos < 1e9
    ? v.seconds * 1000 + v.nanos / 1e6
    : null;
}
function duration(
  v: { seconds: number; nanos: number } | undefined,
): number | null {
  return v && v.seconds >= 0 ? timestamp(v) : null;
}
export class MessageCollector {
  private definitions = new Map<string, StepDefinition>();
  private docs = new Map<string, GherkinDocument>();
  private pickles = new Map<string, Pickle>();
  private cases = new Map<string, TestCase>();
  private attempts = new Map<string, RawAttempt>();
  private internalHook(id?: string): boolean {
    const h = id ? this.hooks.get(id) : undefined;
    const uri = h?.sourceReference?.uri?.replaceAll("\\", "/") ?? "";
    return (
      /(?:^|\/)node_modules\/cucumber-playwright-api-html-report\/dist\/auto-bootstrap\.js$/.test(
        uri,
      ) &&
      ((h?.type === "BEFORE_TEST_CASE" &&
        h.name === "Initialize automatic API evidence") ||
        (h?.type === "AFTER_TEST_CASE" &&
          h.name === "Finalize automatic API evidence"))
    );
  }
  private hooks = new Map<string, Hook>();
  private runStarts = new Map<string, TestRunHookStarted>();
  private runResults = new Map<string, TestStepResult>();
  private runAttachments: NonNullable<Envelope["attachment"]>[] = [];
  private start: number | null = null;
  private end: number | null = null;
  private success: boolean | null = null;
  private warnings: string[] = [];
  constructor(private options: ReportOptions = {}) {}
  consume(e: Envelope): void {
    try {
      if (e.gherkinDocument)
        this.docs.set(e.gherkinDocument.uri ?? "", e.gherkinDocument);
      if (e.pickle) {
        if (
          typeof e.pickle.name === "string" &&
          Array.isArray(e.pickle.steps) &&
          Array.isArray(e.pickle.astNodeIds) &&
          Array.isArray(e.pickle.tags)
        )
          this.pickles.set(e.pickle.id, e.pickle);
        else
          this.warnings.push(
            "Malformed Pickle; execution metadata unavailable",
          );
      }
      if (e.testCase) {
        if (Array.isArray(e.testCase.testSteps))
          this.cases.set(e.testCase.id, e.testCase);
        else this.warnings.push("Malformed TestCase; step plan unavailable");
      }
      if (e.stepDefinition)
        this.definitions.set(e.stepDefinition.id, e.stepDefinition);
      if (e.hook) this.hooks.set(e.hook.id, e.hook);
      if (e.testRunStarted) {
        this.start = timestamp(e.testRunStarted.timestamp);
        if (this.start === null)
          this.warnings.push("Run start timestamp invalid or unavailable");
      }
      if (e.testRunFinished) {
        this.end = timestamp(e.testRunFinished.timestamp);
        this.success = e.testRunFinished.success;
        if (e.testRunFinished.exception || e.testRunFinished.message)
          this.warnings.push(
            "Run-level failure: " +
              safeError(
                {
                  message:
                    e.testRunFinished.exception?.message ??
                    e.testRunFinished.message,
                },
                this.options,
              ),
          );
      }
      if (e.testCaseStarted)
        this.attempts.set(e.testCaseStarted.id, {
          start: e.testCaseStarted,
          results: new Map(),
          stepStarts: new Map(),
          stepEnds: new Map(),
          attachments: [],
        });
      if (e.testStepStarted) {
        const a = this.attempts.get(e.testStepStarted.testCaseStartedId);
        const t = timestamp(e.testStepStarted.timestamp);
        if (a && t !== null) a.stepStarts.set(e.testStepStarted.testStepId, t);
      }
      if (e.testStepFinished) {
        const a = this.attempts.get(e.testStepFinished.testCaseStartedId);
        const finishedAt = timestamp(e.testStepFinished.timestamp);
        if (a && finishedAt !== null)
          a.stepEnds.set(e.testStepFinished.testStepId, finishedAt);
        const result = e.testStepFinished.testStepResult;
        if (!result || typeof result !== "object")
          this.warnings.push(
            "Missing step result; execution remains incomplete",
          );
        else if (a) {
          const known = Object.values(TestStepResultStatus).includes(
            result.status,
          );
          if (!known)
            this.warnings.push("Unsupported step status; shown as UNKNOWN");
          if (known)
            a.results.set(e.testStepFinished.testStepId, {
              ...result,
              status: known ? result.status : TestStepResultStatus.UNKNOWN,
            });
        } else this.warnings.push("Step result has no known attempt");
      }
      if (e.testCaseFinished) {
        const a = this.attempts.get(e.testCaseFinished.testCaseStartedId);
        if (a) a.finish = e.testCaseFinished;
        else this.warnings.push("Attempt completion has no start");
      }
      if (e.attachment) {
        const a = e.attachment.testCaseStartedId
          ? this.attempts.get(e.attachment.testCaseStartedId)
          : undefined;
        if (a) a.attachments.push(e.attachment);
        else this.runAttachments.push(e.attachment);
      }
      if (e.externalAttachment)
        this.warnings.push(
          "External attachment envelope omitted; use the explicit artifact helper for reviewed local filenames",
        );
      if (e.testRunHookStarted)
        this.runStarts.set(e.testRunHookStarted.id, e.testRunHookStarted);
      if (e.testRunHookFinished)
        this.runResults.set(
          e.testRunHookFinished.testRunHookStartedId,
          e.testRunHookFinished.result,
        );
      if (e.parseError)
        this.warnings.push("Gherkin parse error (raw source omitted)");
    } catch {
      this.warnings.push(
        "Malformed Cucumber envelope; affected data may be incomplete",
      );
    }
  }
  finish(): ExecutionModel {
    const o = this.options,
      text = (s: string) => cleanText(s, o),
      file = (s: string) => text(path.basename(s.replaceAll("\\", "/")));
    const astSteps = new Map<string, { step: Step; background: boolean }>(),
      astScenarios = new Map<
        string,
        { scenario: AstScenario; rule?: string }
      >(),
      examples = new Map<string, unknown>();
    for (const doc of this.docs.values()) {
      const collect = (
        children: NonNullable<GherkinDocument["feature"]>["children"],
        rule?: string,
      ): void => {
        for (const child of children) {
          if (child.background)
            for (const s of child.background.steps)
              astSteps.set(s.id, { step: s, background: true });
          if (child.scenario) {
            const s = child.scenario;
            astScenarios.set(s.id, { scenario: s, rule });
            for (const step of s.steps)
              astSteps.set(step.id, { step, background: false });
            for (const ex of s.examples)
              for (const row of ex.tableBody)
                examples.set(
                  row.id,
                  structured(
                    Object.fromEntries(
                      row.cells.map((c, i) => [
                        ex.tableHeader?.cells[i]?.value ?? String(i),
                        /^-?\d+(?:\.\d+)?$/.test(c.value)
                          ? Number(c.value)
                          : c.value,
                      ]),
                    ),
                    o,
                  ),
                );
          }
          if (child.rule) collect(child.rule.children, text(child.rule.name));
        }
      };
      collect(doc.feature?.children ?? []);
    }
    const featureUris = new Map<string, string>();
    const scenarios = new Map<string, Scenario>(),
      warning = [...this.warnings];
    let evidenceBytes = 0,
      captured = 0,
      omitted = 0;
    const attachment = (
      att: NonNullable<Envelope["attachment"]>,
      scope: string,
    ): EvidenceAttachment => {
      const bytes =
        att.contentEncoding === "BASE64"
          ? Buffer.from(att.body, "base64")
          : Buffer.from(att.body);
      const limit = o.maxAttachmentBytes ?? 524288;
      if (bytes.length > limit)
        return {
          type: text(att.mediaType),
          state: "omitted: attachment size limit",
        };
      if (evidenceBytes + bytes.length > evidenceLimit(o))
        return {
          type: text(att.mediaType),
          state: "omitted: report evidence cap",
        };
      if (
        o.screenshots &&
        att.mediaType === "image/png" &&
        bytes
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      ) {
        evidenceBytes += bytes.length;
        return {
          type: "image/png",
          state: "embedded (explicit opt-in; pixels not redacted)",
          image: "data:image/png;base64," + bytes.toString("base64"),
        };
      }
      if (
        o.textAttachments &&
        /^(text\/plain|application\/json)$/.test(att.mediaType)
      ) {
        evidenceBytes += bytes.length;
        let value: unknown;
        try {
          value = JSON.parse(bytes.toString());
        } catch {
          value = undefined;
        }
        return {
          type: text(att.mediaType),
          state:
            value === undefined
              ? o.textBodies !== false
                ? "sanitized text (explicit opt-in)"
                : "omitted: free text not trusted"
              : "sanitized JSON",
          text:
            value === undefined
              ? o.textBodies !== false
                ? text(bytes.toString())
                : undefined
              : structured(value, o),
        };
      }
      if (att.mediaType !== MIME)
        warning.push(
          "Attachment omitted by policy at " +
            scope +
            " (" +
            text(att.mediaType) +
            ")",
        );
      return {
        type: text(att.mediaType),
        state: "omitted: unsupported or disabled attachment",
      };
    };
    for (const raw of this.attempts.values()) {
      const tc = this.cases.get(raw.start.testCaseId),
        p = tc ? this.pickles.get(tc.pickleId) : undefined;
      if (!tc || !p) {
        warning.push(
          "Attempt missing TestCase/Pickle; retained as incomplete scenario",
        );
      }
      const id = p?.id ?? tc?.pickleId ?? "missing:" + raw.start.id,
        ast = p?.astNodeIds.map((a) => astScenarios.get(a)).find(Boolean),
        featureId = createHash("sha256")
          .update(p?.uri ?? "unavailable")
          .digest("hex")
          .slice(0, 20);
      featureUris.set(featureId, p?.uri ?? "unavailable");
      let s = scenarios.get(id);
      if (!s) {
        s = {
          id,
          name: text(p?.name ?? "Incomplete scenario"),
          description: text(ast?.scenario.description ?? ""),
          featureId,
          rule: ast?.rule,
          outline: ast?.scenario.examples.length
            ? text(ast.scenario.name)
            : undefined,
          example: p?.astNodeIds
            .map((a) => examples.get(a))
            .find((v) => v !== undefined),
          file: file(p?.uri ?? "unavailable"),
          line: p?.location?.line ?? ast?.scenario.location.line,
          tags: p?.tags.map((t) => text(t.name)) ?? [],
          status: "UNKNOWN",
          retried: false,
          attempts: [],
        };
        scenarios.set(id, s);
      }
      const steps: ExecutionStep[] = (tc?.testSteps ?? [])
        .filter((ts) => !this.internalHook(ts.hookId))
        .map((ts) => {
          const ps = p?.steps.find((x) => x.id === ts.pickleStepId),
            astStep = ps?.astNodeIds.map((a) => astSteps.get(a)).find(Boolean),
            h = ts.hookId ? this.hooks.get(ts.hookId) : undefined,
            r = raw.results.get(ts.id),
            def = this.definitions.get(ts.stepDefinitionIds?.[0] ?? "");
          return {
            id: ts.id,
            text: text(
              ps?.text ??
                h?.name ??
                h?.type ??
                (ts.hookId
                  ? "Hook metadata unavailable"
                  : "Step metadata unavailable"),
            ),
            keyword: astStep?.step.keyword ?? "",
            semantic: ps?.type ?? "",
            kind: ts.hookId ? "hook" : "step",
            phase: ts.hookId
              ? (h?.type ?? "SCENARIO_HOOK")
              : astStep?.background
                ? "BACKGROUND"
                : "SCENARIO",
            line:
              astStep?.step.location.line ?? h?.sourceReference.location?.line,
            sourceFile:
              (def?.sourceReference.uri ?? h?.sourceReference.uri)
                ? file(def?.sourceReference.uri ?? h?.sourceReference.uri ?? "")
                : undefined,
            sourceLine:
              def?.sourceReference.location?.line ??
              h?.sourceReference.location?.line,
            status: r?.status ?? "UNKNOWN",
            started: raw.stepStarts.get(ts.id),
            completed: raw.stepEnds.get(ts.id),
            duration: duration(r?.duration),
            error:
              r?.message || r?.exception
                ? o.diagnosticErrorMessages
                  ? text(
                      (r.exception?.message ?? r.message ?? "").split(
                        /\n\s+at /,
                      )[0],
                    )
                  : safeError({ message: r.exception?.message ?? r.message }, o)
                : undefined,
            skipReason:
              r?.status === "SKIPPED" && (r.message || r.exception?.message)
                ? text(r.exception?.message ?? r.message ?? "")
                : undefined,
            argument: ps?.argument?.dataTable
              ? {
                  dataTable: structured(
                    ps.argument.dataTable.rows
                      .slice(1)
                      .map((row) =>
                        Object.fromEntries(
                          row.cells.map((cell, i) => [
                            ps.argument!.dataTable!.rows[0]?.cells[i]?.value ??
                              String(i),
                            cell.value,
                          ]),
                        ),
                      ),
                    o,
                  ),
                }
              : ps?.argument?.docString
                ? {
                    docString: {
                      mediaType:
                        ps.argument.docString.mediaType ?? "unspecified",
                      body: body(
                        Buffer.from(ps.argument.docString.content),
                        o,
                        ps.argument.docString.mediaType ?? "application/json",
                      ),
                    },
                  }
                : undefined,
            calls: [],
            assertions: [],
            attachments: [],
          };
        });
      let preceding: ExecutionStep | undefined;
      for (const step of steps) {
        if (step.status === "SKIPPED" && preceding)
          step.skipContext =
            "Preceding " +
            preceding.kind +
            ": " +
            preceding.text +
            " · " +
            preceding.status +
            (preceding.error ? " · " + preceding.error : "");
        if (
          ["FAILED", "AMBIGUOUS", "UNDEFINED", "PENDING"].includes(step.status)
        )
          preceding ??= step;
      }
      const a: Attempt = {
        id: raw.start.id,
        number: raw.start.attempt,
        worker: text(raw.start.workerId ?? "not exposed"),
        status:
          raw.finish &&
          steps.length &&
          steps.every((st) => raw.results.has(st.id))
            ? getWorstTestStepResult([...raw.results.values()]).status
            : "UNKNOWN",
        started: timestamp(raw.start.timestamp),
        completed: raw.finish ? timestamp(raw.finish.timestamp) : null,
        duration: steps.reduce((n, s) => n + (s.duration ?? 0), 0),
        complete: !!raw.finish,
        willRetry: raw.finish?.willBeRetried ?? false,
        steps,
        calls: [],
        assertions: [],
        warnings: [],
      };
      for (const st of tc?.testSteps ?? []) {
        const result = raw.results.get(st.id);
        if (
          this.internalHook(st.hookId) &&
          result &&
          !["PASSED", "SKIPPED"].includes(result.status)
        )
          a.warnings.push(
            "Reporter internal operation failed: " +
              text(result.message ?? result.status),
          );
      }
      if (raw.finish && steps.some((st) => !raw.results.has(st.id)))
        a.warnings.push("Missing step results; attempt status UNKNOWN");
      if (!raw.finish)
        a.warnings.push("Attempt incomplete: no testCaseFinished");
      if (a.started === null) a.warnings.push("Attempt timestamp invalid");
      const http = new Map<
        string,
        { value: HttpEvidence; step?: ExecutionStep; cost: number }
      >();
      for (const att of raw.attachments) {
        const owner = steps.find((st) => st.id === att.testStepId);
        if (att.mediaType === "application/vnd.cucumber-playwright-skip+json") {
          try {
            if (Buffer.byteLength(att.body) > 4096) throw Error();
            const reason = JSON.parse(
              att.contentEncoding === "BASE64"
                ? Buffer.from(att.body, "base64").toString()
                : att.body,
            );
            if (
              owner?.status === "SKIPPED" &&
              reason.version === 1 &&
              typeof reason.reason === "string" &&
              reason.reason.trim()
            )
              owner.skipReason = text(reason.reason);
          } catch {
            a.warnings.push("Invalid skip evidence omitted");
          }
          continue;
        }
        if (att.mediaType !== MIME) {
          const item = attachment(att, s.name);
          if (owner) owner.attachments.push(item);
          else a.warnings.push("Scenario-level attachment " + item.state);
          continue;
        }
        try {
          const b =
            att.contentEncoding === "BASE64"
              ? Buffer.from(att.body, "base64")
              : Buffer.from(att.body);
          if (b.length > exchangeLimit(o)) {
            a.warnings.push("Evidence exceeds configured exchange byte limit");
            omitted++;
            continue;
          }
          const rawEvidence = JSON.parse(b.toString()) as {
            schema?: string;
            version?: number;
            kind?: string;
            value?: unknown;
            name?: string;
            mediaType?: string;
          };
          if (
            rawEvidence.schema === "cucumber-playwright-evidence" &&
            rawEvidence.version === 1 &&
            ["note", "artifact"].includes(rawEvidence.kind ?? "")
          ) {
            if (evidenceBytes + b.length > evidenceLimit(o)) {
              a.warnings.push("Optional evidence omitted by report cap");
              continue;
            }
            evidenceBytes += b.length;
            const item: EvidenceAttachment =
              rawEvidence.kind === "note"
                ? {
                    type: "text/plain",
                    state: "sanitized package note",
                    text:
                      typeof rawEvidence.value === "string"
                        ? o.textBodies !== false
                          ? text(rawEvidence.value)
                          : "[OMITTED: text policy]"
                        : structured(rawEvidence.value, o),
                  }
                : o.externalArtifacts &&
                    typeof rawEvidence.name === "string" &&
                    /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,119}\.(zip|webm|mp4)$/i.test(
                      rawEvidence.name,
                    ) &&
                    !rawEvidence.name.includes("..")
                  ? {
                      type: text(
                        rawEvidence.mediaType ?? "application/octet-stream",
                      ),
                      state:
                        "external optional artifact; not embedded; provide file beside this report",
                      externalName: rawEvidence.name,
                    }
                  : {
                      type: "external artifact",
                      state: "omitted: external artifact policy",
                    };
            owner?.attachments.push(item);
            continue;
          }
          let e = rawEvidence as HttpEvidence | AssertionEvidence;
          if (e.schema !== "cucumber-playwright-evidence" || e.version !== 1) {
            a.warnings.push("Unsupported API evidence schema/version");
            continue;
          }
          if (e.kind === "http") {
            e.response = e.response ?? {
              status: null,
              headers: "Unavailable",
              body: { state: "unavailable" },
            };
            e.response.status = e.response.status ?? null;
            e.query = e.query ?? [];
            e.warnings = e.warnings ?? [];
            e.elapsed = e.elapsed ?? null;

            if (
              typeof e.id !== "string" ||
              typeof e.url !== "string" ||
              typeof e.method !== "string" ||
              !Number.isFinite(e.order) ||
              !e.request ||
              !e.response ||
              !Array.isArray(e.query) ||
              !Array.isArray(e.warnings) ||
              !(
                e.response.status === null ||
                Number.isInteger(e.response.status)
              ) ||
              !(e.elapsed === null || Number.isFinite(e.elapsed))
            )
              throw Error();
            const original = e;
            e = {
              schema: "cucumber-playwright-evidence",
              version: 1,
              kind: "http",
              id: text(original.id),
              phase: original.phase === "complete" ? "complete" : "started",
              order: original.order,
              started: original.started,
              completed: Number.isFinite(original.completed)
                ? original.completed
                : undefined,
              elapsed: original.elapsed,
              method: text(original.method),
              name: original.name ? text(original.name) : undefined,
              ...safeURL(original.url, o),
              request: {
                source: text(
                  original.request.source ??
                    "Request configuration unavailable",
                ),
                encoding: [
                  "json",
                  "text",
                  "form",
                  "binary",
                  "multipart",
                  "none",
                ].includes(original.request.encoding ?? "")
                  ? original.request.encoding
                  : undefined,
                maxRedirects:
                  typeof original.request.maxRedirects === "number" &&
                  Number.isInteger(original.request.maxRedirects) &&
                  original.request.maxRedirects >= 0
                    ? original.request.maxRedirects
                    : undefined,
                bodyPresent:
                  typeof original.request.bodyPresent === "boolean"
                    ? original.request.bodyPresent
                    : undefined,
                warnings: Array.isArray(original.request.warnings)
                  ? original.request.warnings
                      .slice(0, 8)
                      .map((w) => text(String(w)))
                  : ["Context defaults and wire headers unavailable"],
                headers:
                  typeof original.request.headers === "object"
                    ? headers(
                        original.request.headers as Record<string, string>,
                        o,
                      )
                    : "Unavailable or omitted",
                body: normalizeBody(original.request.body, {
                  ...o,
                  bodies: o.bodies !== false && o.requestBodies !== false,
                }),
                options:
                  original.request.options &&
                  typeof original.request.options === "object"
                    ? Object.fromEntries(
                        Object.entries(original.request.options).filter(
                          ([k, v]) =>
                            [
                              "timeout",
                              "maxRetries",
                              "failOnStatusCode",
                              "ignoreHTTPSErrors",
                            ].includes(k) &&
                            ["number", "boolean"].includes(typeof v),
                        ),
                      )
                    : undefined,
                params: structured(original.request.params, o),
              },
              response: {
                status: original.response.status,
                headersArray: headerEntries(original.response.headersArray, o),
                url: original.response.url
                  ? safeURL(original.response.url, o).url
                  : undefined,
                headers:
                  typeof original.response.headers === "object"
                    ? headers(
                        original.response.headers as Record<string, string>,
                        o,
                      )
                    : "Unavailable or omitted",
                body: normalizeBody(original.response.body, {
                  ...o,
                  bodies: o.bodies !== false && o.responseBodies !== false,
                }),
              },
              errorCode:
                typeof original.errorCode === "string" &&
                /^(?:E[A-Z_]+|TIMEOUT)$/.test(original.errorCode)
                  ? original.errorCode
                  : undefined,
              error: original.error
                ? o.errorDetails
                  ? text(String(original.error))
                  : "Request threw without a returned APIResponse. Transport or configured HTTP-status behavior; raw details omitted by errorDetails policy."
                : undefined,
              warnings: original.warnings.map((w) => text(String(w))),
            };
            const prior = http.get(e.id);
            if (prior?.value.phase === "complete") {
              if (e.phase === "complete")
                a.warnings.push("Duplicate completed call ignored");
              continue;
            }
            if (e.phase === "complete" && prior) {
              evidenceBytes -= prior.cost;
              http.delete(e.id);
            }
            if (
              evidenceBytes + b.length > evidenceLimit(o) ||
              captured >= (o.maxRecords ?? 20000)
            ) {
              omitted++;
              continue;
            }
            evidenceBytes += b.length;
            if (!prior) captured++;
            http.set(e.id, { value: e, step: owner, cost: b.length });
          } else if (e.kind === "assertion") {
            if (
              typeof e.id !== "string" ||
              typeof e.description !== "string" ||
              typeof e.passed !== "boolean"
            )
              throw Error();
            if (evidenceBytes + b.length > evidenceLimit(o)) {
              a.warnings.push("Assertion evidence omitted by report cap");
              continue;
            }
            evidenceBytes += b.length;
            const assertion: AssertionEvidence = {
              schema: "cucumber-playwright-evidence",
              version: 1,
              kind: "assertion",
              id: text(e.id),
              timestamp: Number.isFinite(e.timestamp) ? e.timestamp : undefined,
              callId: e.callId ? text(e.callId) : undefined,
              description: text(e.description),
              subject: text(e.subject ?? "unspecified"),
              passed: e.passed,
              expected: structured(e.expected, o, String(e.subject ?? "")),
              actual: structured(e.actual, o, String(e.subject ?? "")),
            };
            a.assertions.push(assertion);
            owner?.assertions.push(assertion);
            if (
              owner?.error &&
              (sensitive(assertion.subject, o) ||
                JSON.stringify([assertion.expected, assertion.actual]).includes(
                  "[REDACTED]",
                ))
            )
              owner.error =
                "Assertion failure for sensitive field; values redacted.";
          } else
            a.warnings.push(
              "Evidence collection warning or unsupported evidence kind",
            );
        } catch {
          a.warnings.push(
            "Missing or malformed API evidence (unsafe raw content omitted)",
          );
        }
      }
      for (const { value, step } of [...http.values()].sort(
        (x, y) => x.value.order - y.value.order,
      )) {
        a.calls.push(value);
        step?.calls.push(value);
        if (!step)
          a.warnings.push(
            "HTTP evidence is scenario-level: no verified step/hook relationship",
          );
      }
      for (const assertion of a.assertions)
        if (assertion.callId && !a.calls.some((c) => c.id === assertion.callId))
          a.warnings.push(
            "Assertion references unavailable call; shown at step/scenario scope",
          );
      s.attempts.push(a);
    }
    for (const s of scenarios.values()) {
      s.attempts.sort((a, b) => a.number - b.number);
      s.status = s.attempts.at(-1)?.status ?? "UNKNOWN";
      s.retried = s.attempts.length > 1;
    }
    const features: Feature[] = [
      ...new Set([...scenarios.values()].map((s) => s.featureId)),
    ].map((id) => {
      const f = this.docs.get(featureUris.get(id) ?? "")?.feature,
        ss = [...scenarios.values()].filter((s) => s.featureId === id);
      return {
        id,
        name: text(f?.name ?? "Feature unavailable"),
        description: text(f?.description ?? ""),
        tags: f?.tags.map((t) => text(t.name)) ?? [],
        file: file(featureUris.get(id) ?? "unavailable"),
        line: f?.location.line,
        duration: ss.reduce(
          (n, s) => n + s.attempts.reduce((v, a) => v + a.duration, 0),
          0,
        ),
        scenarios: ss.length,
        outcomes: count(ss.map((s) => s.status)),
      };
    });
    const runHooks: ExecutionStep[] = [...this.runStarts.values()]
      .filter((st) => !this.internalHook(st.hookId))
      .map((st) => {
        const h = this.hooks.get(st.hookId),
          r = this.runResults.get(st.id);
        return {
          id: st.id,
          text: text(h?.name ?? h?.type ?? "Run hook"),
          keyword: "",
          semantic: "",
          kind: "hook",
          phase: h?.type ?? "RUN_HOOK",
          worker: st.workerId ?? "coordinator",
          scopeName: text(h?.name ?? h?.type ?? "Run hook"),
          sourceFile: h?.sourceReference?.uri
            ? file(h.sourceReference.uri)
            : undefined,
          sourceLine: h?.sourceReference?.location?.line,
          started: timestamp(st.timestamp) ?? undefined,
          status: r?.status ?? "UNKNOWN",
          duration: duration(r?.duration),
          error:
            r?.message || r?.exception
              ? safeError({ message: r.exception?.message ?? r.message }, o)
              : undefined,
          calls: [],
          assertions: [],
          attachments: this.runAttachments
            .filter((a) => a.testRunHookStartedId === st.id)
            .map((a) => attachment(a, "run hook")),
        };
      });
    if (this.runAttachments.some((a) => !a.testRunHookStartedId))
      warning.push("Unassociated run-level attachments omitted");
    const ss = [...scenarios.values()],
      aa = ss.flatMap((s) => s.attempts),
      all = aa.flatMap((a) => a.calls),
      timings = all
        .map((c) => c.elapsed)
        .filter((v): v is number => v !== null && Number.isFinite(v));
    const runDuration =
      this.start !== null && this.end !== null && this.end >= this.start
        ? this.end - this.start
        : null;
    if (runDuration === null)
      warning.push(
        "Run duration unavailable: missing or invalid lifecycle timestamps",
      );
    if (this.success === null)
      warning.push("Incomplete run: testRunFinished unavailable");
    if (omitted)
      warning.push(omitted + " HTTP evidence records omitted by report cap");
    return {
      schema: "cucumber-playwright-api-html-report",
      version: 1,
      adapter: "cucumber",
      title: text(o.title ?? "Cucumber + Playwright API Report"),
      project: text(o.project ?? ""),
      environment: text(o.environment ?? ""),
      generated: new Date().toISOString(),
      run: {
        success: this.success,
        status:
          this.success === null
            ? "UNKNOWN"
            : this.success
              ? "PASSED"
              : "FAILED",
        started: this.start,
        duration: runDuration,
      },
      features,
      scenarios: ss,
      runHooks,
      warnings: warning,
      summary: {
        outcomes: count(ss.map((s) => s.status)),
        attempts: aa.length,
        steps: count(
          aa.flatMap((a) =>
            a.steps.filter((s) => s.kind === "step").map((s) => s.status),
          ),
        ),
        hooks: count([
          ...aa.flatMap((a) =>
            a.steps.filter((s) => s.kind === "hook").map((s) => s.status),
          ),
          ...runHooks.map((h) => h.status),
        ]),
        calls: all.length,
        omitted,
        statuses: count(
          all.map((c) => String(c.response.status ?? "No response")),
        ),
        transportErrors: all.filter((c) => c.error).length,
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
      },
    };
  }
}
