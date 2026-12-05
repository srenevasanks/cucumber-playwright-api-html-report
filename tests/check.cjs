const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { run } = require("../scripts/run.cjs");
const root = path.resolve(__dirname, ".."),
  out = path.resolve(root, "../../work/cucumber-testing/validation");
fs.mkdirSync(out, { recursive: true });
function read(file) {
  return JSON.parse(
    fs
      .readFileSync(file, "utf8")
      .replace(/^\uFEFF/, "")
      .split('<script id="report-data" type="application/json">')[1]
      .split("</script>")[0],
  );
}
exports.read = read;
async function main() {
  const { MessageCollector, percentile } = await import("../dist/model.js"),
    { renderReport } = await import("../dist/render.js"),
    { createCapture, MIME } = await import("../dist/capture.js");
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(percentile([1, 2, 3, 4], 0.9), 3.7);
  assert.equal(percentile([4], 0.99), 4);
  const records = [];
  for (const [name, options, expected] of [
    ["normal", {}, 0],
    ["diagnostic", {}, 1],
    ["edge", {}, 1],
    ["tags", { tags: "@normal and @negative" }, 0],
    ["no-api", { tags: "@no-api and not @comprehensive" }, 1],
    ["browser", {}, 0],
    ["global-before", { globalFail: "before", workers: 0 }, 1],
    ["global-after", { globalFail: "after", workers: 0 }, 1],
  ]) {
    const result = await run(name, { ...options, validation: true });
    assert.equal(result.code, expected, result.log);
    assert(
      fs.existsSync(path.join(result.out, "report.html")),
      name + " report missing",
    );
    const d = read(path.join(result.out, "report.html"));
    const envelopes = fs
        .readFileSync(path.join(result.out, "messages.ndjson"), "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map(JSON.parse),
      collector = new MessageCollector({
        safeBodyKeys: ["name", "status", "value", "note"],
        secretValues: ["SYNTHETIC_LABEL_SECRET", "SYNTHETIC_TEXT_SECRET"],
        textBodies: true,
      });
    envelopes.forEach((e) => collector.consume(e));
    const rebuilt = collector.finish();
    assert.deepEqual(
      rebuilt.summary,
      d.summary,
      "Formatter must match independently replayed messages",
    );
    const starts = envelopes
      .filter((e) => e.testCaseStarted)
      .map((e) => e.testCaseStarted);
    assert.equal(starts.length, d.summary.attempts);
    const testCases = new Map(
      envelopes
        .filter((e) => e.testCase)
        .map((e) => [e.testCase.id, e.testCase]),
    );
    assert.equal(
      new Set(starts.map((s) => testCases.get(s.testCaseId).pickleId)).size,
      d.scenarios.length,
    );
    const results = new Map();
    for (const e of envelopes)
      if (e.testStepFinished) {
        const t = e.testStepFinished;
        results.set(t.testCaseStartedId + ":" + t.testStepId, t.testStepResult);
      }
    const { getWorstTestStepResult } = await import("@cucumber/messages");
    for (const s of d.scenarios) {
      for (const a of s.attempts) {
        const native = starts.find((st) => st.id === a.id),
          tc = testCases.get(native.testCaseId);
        assert.equal(a.number, native.attempt);
        assert.equal(a.worker, native.workerId ?? "not exposed");
        assert.deepEqual(
          a.steps.map((st) => st.id),
          tc.testSteps.map((st) => st.id),
        );
        for (const st of a.steps) {
          const r = results.get(a.id + ":" + st.id);
          assert.equal(st.status, r?.status ?? "UNKNOWN");
          if (r)
            assert.equal(
              st.duration,
              r.duration.seconds * 1000 + r.duration.nanos / 1e6,
            );
        }
        assert.equal(
          a.status,
          getWorstTestStepResult(
            tc.testSteps
              .map((st) => results.get(a.id + ":" + st.id))
              .filter(Boolean),
          ).status,
        );
      }
    }
    const calls = d.scenarios.flatMap((s) =>
      s.attempts.flatMap((a) => a.calls),
    );
    assert.equal(new Set(calls.map((c) => c.id)).size, calls.length);
    for (const s of d.scenarios)
      for (const a of s.attempts) {
        const owned = a.steps.flatMap((st) => st.calls);
        assert(owned.every((c) => a.calls.some((x) => x.id === c.id)));
        assert.deepEqual(
          a.calls.map((c) => c.order),
          [...a.calls.map((c) => c.order)].sort((a, b) => a - b),
        );
      }
    if (name === "normal") {
      assert.equal(d.scenarios.length, 9);
      assert.equal(d.summary.outcomes.PASSED, 9);
      assert.equal(d.summary.calls, 36);
      assert.equal(d.features.length, 2);
      assert.equal(
        d.scenarios.filter((s) => s.name === "Duplicate scenario title").length,
        2,
      );
      const outlines = d.scenarios.filter((s) => s.outline);
      assert.equal(outlines.length, 4);
      assert(outlines.every((s) => s.example));
      assert(d.scenarios.some((s) => s.rule));
      assert(
        d.scenarios
          .flatMap((s) => s.attempts.flatMap((a) => a.steps))
          .some((st) => st.keyword.trim() === "But"),
      );
      const overlap = d.scenarios
        .find((s) => s.name.startsWith("Multiple calls"))
        .attempts[0].steps.find((st) => st.calls.length === 3).calls;
      assert(overlap[0].elapsed > overlap[1].elapsed);
      assert.equal(
        new Set(d.scenarios.flatMap((s) => s.attempts.map((a) => a.worker)))
          .size,
        2,
      );
    }
    if (name === "diagnostic") {
      assert.equal(d.scenarios.length, 12);
      assert.deepEqual(d.summary.outcomes, { PASSED: 4, FAILED: 8 });
      assert.equal(d.summary.attempts, 21);
      assert.equal(d.summary.calls, 69);
      const negative = d.scenarios.find((s) =>
        s.name.startsWith("Expected 404"),
      );
      assert.equal(negative.status, "PASSED");
      assert(negative.attempts[0].calls.some((c) => c.response.status === 404));
      const retry = d.scenarios.find((s) =>
        s.name.startsWith("A failed attempt"),
      );
      assert.deepEqual(
        retry.attempts.map((a) => a.status),
        ["FAILED", "PASSED"],
      );
      const workflow = d.scenarios.find((s) =>
        s.name.startsWith("Investigate workflow"),
      );
      for (const a of workflow.attempts) {
        const assertion = a.assertions.find((x) => x.expected === 999);
        assert.equal(assertion.actual, 7);
        assert.equal(
          a.calls.find((c) => c.id === assertion.callId).response.status,
          200,
        );
        const owner = a.steps.find((st) =>
          st.assertions.some((x) => x.id === assertion.id),
        );
        assert.equal(owner.status, "FAILED");
        assert.equal(
          a.steps.find((st) => st.calls.some((c) => c.id === assertion.callId))
            .status,
          "PASSED",
        );
      }
      const cleanup = d.scenarios.find((s) =>
        s.name.startsWith("Cleanup fails"),
      );
      assert(
        cleanup.attempts.every((a) =>
          a.steps
            .filter((st) => st.kind === "step")
            .every((st) => st.status === "PASSED"),
        ),
      );
      assert(
        cleanup.attempts.some((a) =>
          a.steps.some(
            (st) => st.phase === "AFTER_TEST_CASE" && st.status === "FAILED",
          ),
        ),
      );
      assert(
        calls.filter((c) => c.error).every((c) => c.response.status === null),
      );
    }
    if (name === "edge") {
      for (const status of [
        "PASSED",
        "FAILED",
        "SKIPPED",
        "PENDING",
        "UNDEFINED",
        "AMBIGUOUS",
      ])
        assert(d.summary.outcomes[status] > 0, status);
      assert(
        d.scenarios.some((s) =>
          s.attempts.some((a) =>
            a.warnings.some((w) => w.includes("malformed")),
          ),
        ),
      );
      const large = calls.find((c) => new URL(c.url).pathname === "/large");
      assert.equal(
        large.response.body.value.value,
        "X".repeat(40000),
        "large response is fully retained by default",
      );
      assert.equal(JSON.parse(large.response.body.raw).value.length, 40000);
      assert(calls.some((c) => c.response.body.state.includes("malformed")));
      assert(calls.some((c) => c.response.body.state === "empty"));
      assert(calls.some((c) => c.response.body.state.includes("binary")));
      assert(calls.some((c) => c.response.status === 302));
      assert(
        calls.some(
          (c) =>
            c.request.body.state.includes("disabled") ||
            c.response.body.state.includes("disabled"),
        ),
      );
    }
    if (name === "tags") {
      assert.equal(d.scenarios.length, 4);
      assert(d.scenarios.every((s) => s.tags.includes("@negative")));
    }
    if (name === "no-api") {
      assert.equal(d.summary.calls, 0);
      assert.equal(d.scenarios.length, 2);
    }
    if (name === "browser") {
      assert(
        d.scenarios
          .flatMap((s) =>
            s.attempts.flatMap((a) => a.steps.flatMap((st) => st.attachments)),
          )
          .some((att) => att.image?.startsWith("data:image/png;base64,")),
      );
    }
    if (name.startsWith("global"))
      assert(d.runHooks.some((h) => h.status === "FAILED"));
    const secretMarkers = [
      "SYNTHETIC_TOKEN_SECRET",
      "SYNTHETIC_BODY_SECRET",
      "SYNTHETIC_COOKIE_SECRET",
      "SYNTHETIC_TEXT_SECRET",
      "SYNTHETIC_QUERY_SECRET",
      "SYNTHETIC_LABEL_SECRET",
      "SYNTHETIC_HEADER_SECRET",
      "SYNTHETIC_FILE_SECRET",
      "SYNTHETIC_SETUP_SECRET",
      "SYNTHETIC_CLEANUP_SECRET",
      "SYNTHETIC_GLOBAL_SECRET",
      "SYNTHETIC_ERROR_SECRET",
      "SYNTHETIC_UNSUPPORTED_SECRET",
    ];
    const html = fs.readFileSync(path.join(result.out, "report.html"), "utf8");
    for (const marker of secretMarkers)
      assert(!html.includes(marker), name + " leaked " + marker);
    for (const e of envelopes)
      if (e.attachment?.mediaType === MIME) {
        const v = e.attachment,
          raw =
            v.contentEncoding === "BASE64"
              ? Buffer.from(v.body, "base64").toString()
              : v.body;
        if (
          raw.includes('"version":1') &&
          raw.includes('"schema":"cucumber-playwright-evidence"') &&
          raw.includes('"id"')
        )
          for (const marker of secretMarkers)
            assert(!raw.includes(marker), "attachment leak " + marker);
      }
    records.push({
      name,
      exit: result.code,
      features: d.features.length,
      scenarios: d.scenarios.length,
      outcomes: d.summary.outcomes,
      attempts: d.summary.attempts,
      calls: d.summary.calls,
      gherkinStepResults: d.summary.steps,
      hookResults: d.summary.hooks,
    });
  }
  // Malformed/partial streams produce a valid incomplete report with visible warnings.
  const partial = new MessageCollector();
  partial.consume({
    testRunStarted: { timestamp: { seconds: NaN, nanos: 0 } },
  });
  partial.consume({
    testStepFinished: {
      testCaseStartedId: "missing",
      testStepId: "missing",
      timestamp: { seconds: 0, nanos: 0 },
      testStepResult: { status: "FAILED", duration: { seconds: 0, nanos: 0 } },
    },
  });
  assert(partial.finish().warnings.length >= 3);
  assert(
    renderReport(partial.finish()).includes(
      "cucumber-playwright-api-html-report",
    ),
  );
  // Diagnostic sink failures preserve exact response/error/assertion behavior.
  const originalError = new Error("original");
  let sends = 0;
  const recorder = createCapture({
    attach: () => {
      throw Error("sink");
    },
  });
  const fake = {
    status: () => 200,
    url: () => "/ok",
    headers: () => ({ "content-type": "application/json" }),
    body: async () => Buffer.from('{"value":7}'),
  };
  assert.equal(
    await recorder.capture({ method: "GET", url: "/ok" }, async () => {
      sends++;
      return fake;
    }),
    fake,
  );
  assert.equal(sends, 1);
  await assert.rejects(
    recorder.capture({ method: "GET", url: "/ok" }, async () => {
      throw originalError;
    }),
    (e) => e === originalError,
  );
  await assert.rejects(
    recorder.check(
      fake,
      { description: "failure", expected: 999, actual: 7 },
      () => {
        throw originalError;
      },
    ),
    (e) => e === originalError,
  );
  assert(recorder.warnings.length);
  fs.writeFileSync(
    path.join(out, "execution-checks.json"),
    JSON.stringify(records, null, 2),
  );
  console.log(records);
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
