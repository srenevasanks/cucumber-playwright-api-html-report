import type { ExecutionModel } from "./model.js";
import { percentile } from "./model.js";
export interface TimelineEvent {
  id: string;
  at: number | null;
  kind: string;
  outcome: string;
  label: string;
  scenarioId?: string;
  attemptId?: string;
  stepId?: string;
  callId?: string;
  assertionId?: string;
  failure: boolean;
  timestampSource: string;
  error?: string;
}
export function buildForensics(model: ExecutionModel) {
  const timeline: TimelineEvent[] = [],
    endpoints = new Map<
      string,
      {
        method: string;
        path: string;
        calls: number;
        statuses: Record<string, number>;
        durations: number[];
        slowestId?: string;
        slowest: number;
      }
    >();
  const add = (event: TimelineEvent) => timeline.push(event);
  const scopes = [
    ...model.scenarios.flatMap((s) =>
      s.attempts.map((a) => ({
        scenarioId: s.id,
        attemptId: a.id,
        attempt: a,
        label: s.name + " · Retry " + a.number,
        steps: a.steps,
        calls: a.calls,
        assertions: a.assertions,
      })),
    ),
    ...model.runHooks.map((h) => ({
      scenarioId: undefined,
      attemptId: undefined,
      attempt: undefined,
      label: h.text,
      steps: [h],
      calls: h.calls,
      assertions: h.assertions,
    })),
  ];
  for (const scope of scopes) {
    const base = { scenarioId: scope.scenarioId, attemptId: scope.attemptId };
    if (scope.attempt) {
      const a = scope.attempt,
        at = a.started,
        ended =
          a.completed ??
          (a.started !== null && a.complete ? a.started + a.duration : null);
      add({
        ...base,
        id: "attempt:" + a.id + ":start",
        at,
        kind: "attempt start",
        outcome: "STARTED",
        label: scope.label,
        failure: false,
        timestampSource:
          at === null ? "Unavailable" : "Public runner attempt start",
      });
      add({
        ...base,
        id: "attempt:" + a.id + ":end",
        at: ended,
        kind: ended === null ? "attempt incomplete" : "attempt completion",
        outcome: a.nativeStatus ?? a.status,
        label: scope.label,
        failure: a.status === "FAILED",
        timestampSource:
          ended === null
            ? "Unavailable"
            : a.completed !== undefined
              ? "Public runner attempt completion"
              : "Derived from public native start and duration",
      });
    }
    const flatten = (steps: typeof scope.steps): typeof scope.steps =>
      steps.flatMap((st) => [st, ...flatten(st.substeps ?? [])]);
    for (const step of flatten(scope.steps)) {
      const at = Number.isFinite(step.started) ? step.started! : null;
      add({
        ...base,
        id: (scope.attemptId ?? "run") + ":" + step.id + ":start",
        at,
        kind: step.kind + " start",
        outcome: "STARTED",
        label: scope.label + " / " + step.text,
        stepId: step.id,
        failure: false,
        timestampSource:
          at === null
            ? "Unavailable"
            : "Public runner or captured callback start",
      });
      const end = Number.isFinite(step.completed)
        ? step.completed!
        : at !== null && step.duration !== null
          ? at + step.duration
          : null;
      add({
        ...base,
        id: (scope.attemptId ?? "run") + ":" + step.id + ":end",
        at: end,
        kind: step.kind + (end === null ? " incomplete" : " completion"),
        error: step.error,
        outcome: step.status,
        label: scope.label + " / " + step.text,
        stepId: step.id,
        failure: step.status === "FAILED",
        timestampSource:
          end === null
            ? "Unavailable"
            : step.completed !== undefined
              ? "Public runner/callback completion timestamp"
              : "Derived from public scope start and duration; not a wire timestamp",
      });
    }
    for (const call of scope.calls) {
      const owner = scope.steps.find((st) =>
        st.calls.some((c) => c.id === call.id),
      );
      let path = call.url;
      try {
        path = new URL(call.url).pathname;
      } catch {
        /* The captured URL remains authoritative. */
      }
      const label = call.method + " " + path,
        at =
          Number.isFinite(call.started) && call.started > 0
            ? call.started
            : null;
      add({
        ...base,
        id: call.id + ":start",
        at,
        kind: "request start",
        outcome: "STARTED",
        label: scope.label + " / " + label,
        stepId: owner?.id,
        callId: call.id,
        failure: false,
        timestampSource:
          at === null
            ? "Unavailable"
            : "Capture clock at SDK invocation; not wire timing",
      });
      const completed = Number.isFinite(call.completed)
        ? call.completed!
        : null;
      add({
        ...base,
        id: call.id + ":complete",
        at: completed,
        kind: call.error
          ? "SDK request error"
          : call.phase === "started"
            ? "request incomplete"
            : "response available",
        outcome: call.error
          ? (call.errorCode ?? "No returned APIResponse")
          : String(call.response.status ?? "Unavailable"),
        label: scope.label + " / " + label,
        stepId: owner?.id,
        callId: call.id,
        failure: Boolean(call.error),
        timestampSource:
          completed === null
            ? "Unavailable in this evidence version"
            : "Capture clock when SDK settled; no DNS/TLS/redirect-hop timing",
      });
      const key = call.method + " " + path;
      const row = endpoints.get(key) ?? {
        method: call.method,
        path,
        calls: 0,
        statuses: {},
        durations: [],
        slowest: -1,
      };
      row.calls++;
      const status = call.error
        ? "SDK throw"
        : String(call.response.status ?? "Pending");
      row.statuses[status] = (row.statuses[status] ?? 0) + 1;
      if (call.elapsed !== null && Number.isFinite(call.elapsed)) {
        row.durations.push(call.elapsed);
        if (call.elapsed > row.slowest) {
          row.slowest = call.elapsed;
          row.slowestId = call.id;
        }
      }
      endpoints.set(key, row);
    }
    for (const assertion of scope.assertions) {
      const owner = scope.steps.find((st) =>
        st.assertions.some((a) => a.id === assertion.id),
      );
      add({
        ...base,
        id: assertion.id,
        at: Number.isFinite(assertion.timestamp) ? assertion.timestamp! : null,
        kind: "assertion",
        outcome: assertion.passed ? "PASS" : "FAIL",
        label: scope.label + " / " + assertion.description,
        stepId: owner?.id,
        callId: assertion.callId,
        assertionId: assertion.id,
        failure: !assertion.passed,
        timestampSource:
          assertion.timestamp === undefined
            ? "Unavailable in this evidence version"
            : "Capture clock when the actual assertion settled",
      });
    }
  }
  timeline.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
  const first = timeline.find((e) => e.failure && e.at !== null);
  const firstFailures = first
    ? timeline.filter((e) => e.failure && e.at === first.at).map((e) => e.id)
    : [];
  const unknownFailures = timeline
    .filter((e) => e.failure && e.at === null)
    .map((e) => e.id);
  return {
    version: 1,
    timeline,
    firstFailures,
    unknownFailures,
    notes: [
      "First failure means earliest recorded failure timestamp, not a root-cause claim. Ties and unavailable timestamps are retained. Cross-worker/shard clocks can differ; scope ends derived from native start/duration are labelled.",
      "HTTP 4xx/5xx and GraphQL errors are response facts; expected/unexpected behavior requires actual assertion evidence.",
      "Same endpoint, identifiers or temporal proximity do not prove API dependency. Redirect hops, interim 1xx, DNS/TLS/socket timings and stream chunks are not exposed by APIRequestContext; only its returned response/body is captured.",
      "Raw exception messages are omitted by default for privacy; errorDetails enables sanitized messages. Binary bytes are opaque; unknown credentials inside compressed/encrypted content cannot be detected.",
    ],
    endpoints: [...endpoints.values()]
      .map((e) => ({
        method: e.method,
        path: e.path,
        calls: e.calls,
        statuses: e.statuses,
        timed: e.durations.length,
        average: e.durations.length
          ? e.durations.reduce((a, b) => a + b, 0) / e.durations.length
          : null,
        min: e.durations.length
          ? e.durations.reduce((a, b) => Math.min(a, b), Infinity)
          : null,
        max: e.durations.length ? e.slowest : null,
        p95: percentile(e.durations, 0.95),
        slowestId: e.slowestId,
      }))
      .sort((a, b) => (b.max ?? -1) - (a.max ?? -1)),
  };
}
