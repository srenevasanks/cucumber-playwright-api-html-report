const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { performance } = require("node:perf_hooks");
(async () => {
  const { MessageCollector } = await import("../dist/model.js"),
    { renderReport } = await import("../dist/render.js");
  const base = path.resolve("../../work/cucumber-testing/runs/volume");
  fs.mkdirSync(base, { recursive: true });
  const results = [];
  function events(n) {
    const out = [
      { testRunStarted: { timestamp: { seconds: 1700000000, nanos: 0 } } },
      {
        gherkinDocument: {
          uri: "features/volume.feature",
          comments: [],
          feature: {
            name: "Deterministic volume dataset",
            description: "Synthetic protocol fixture",
            keyword: "Feature",
            language: "en",
            location: { line: 1 },
            tags: [],
            children: [],
          },
        },
      },
    ];
    for (let i = 0; i < n; i++) {
      out.push(
        {
          pickle: {
            id: "p" + i,
            uri: "features/volume.feature",
            name:
              "Scenario " +
              i +
              " — " +
              "Long title Δ ".repeat(i === 0 ? 50 : 1),
            language: "en",
            tags: [],
            astNodeIds: [],
            steps: [
              {
                id: "ps" + i,
                text: "Exercise deterministic API records",
                astNodeIds: [],
              },
            ],
          },
        },
        {
          testCase: {
            id: "tc" + i,
            pickleId: "p" + i,
            testSteps: [{ id: "st" + i, pickleStepId: "ps" + i }],
          },
        },
        {
          testCaseStarted: {
            id: "a" + i,
            testCaseId: "tc" + i,
            attempt: 0,
            workerId: String(i % 2),
            timestamp: { seconds: 1700000000, nanos: 0 },
          },
        },
      );
      for (let j = 0; j < 5; j++)
        out.push({
          attachment: {
            testCaseStartedId: "a" + i,
            testStepId: "st" + i,
            mediaType: "application/vnd.cucumber-playwright-evidence+json",
            contentEncoding: "IDENTITY",
            body: JSON.stringify({
              schema: "cucumber-playwright-evidence",
              version: 1,
              kind: "http",
              id: "c" + i + "-" + j,
              phase: "complete",
              order: j + 1,
              started: 1700000000000,
              elapsed: j + 1,
              method: "GET",
              url: "/repeated/endpoint",
              query: [],
              request: {
                source: "synthetic",
                headers: {},
                body: { state: "empty" },
                params: {},
              },
              response: {
                status: 200,
                headers: {},
                body: { state: "captured", value: { value: j } },
              },
              warnings: [],
            }),
          },
        });
      out.push(
        {
          testStepFinished: {
            testCaseStartedId: "a" + i,
            testStepId: "st" + i,
            timestamp: { seconds: 1700000000, nanos: 1000000 },
            testStepResult: {
              status: "PASSED",
              duration: { seconds: 0, nanos: 1000000 },
            },
          },
        },
        {
          testCaseFinished: {
            testCaseStartedId: "a" + i,
            timestamp: { seconds: 1700000000, nanos: 1000000 },
            willBeRetried: false,
          },
        },
      );
    }
    out.push({
      testRunFinished: {
        success: true,
        timestamp: { seconds: 1700000010, nanos: 0 },
      },
    });
    return out;
  }
  for (const n of [10, 100, 500, 1000]) {
    const start = performance.now(),
      c = new MessageCollector();
    events(n).forEach((e) => c.consume(e));
    const model = c.finish(),
      html = renderReport(model),
      elapsed = performance.now() - start;
    assert.equal(model.scenarios.length, n);
    assert.equal(model.summary.calls, n * 5);
    assert.equal(model.summary.outcomes.PASSED, n);
    fs.writeFileSync(path.join(base, n + ".html"), html);
    results.push({
      scenarios: n,
      calls: n * 5,
      generationMs: elapsed,
      bytes: Buffer.byteLength(html),
    });
  }
  const limited = new MessageCollector({
    maxRecords: 10,
    maxEvidenceBytes: 20000,
  });
  events(100).forEach((e) => limited.consume(e));
  const capped = limited.finish();
  assert(capped.summary.omitted > 0);
  assert(capped.warnings.some((s) => s.includes("cap")));
  fs.writeFileSync(path.join(base, "capped.html"), renderReport(capped));
  const malformed = new MessageCollector();
  const fixture = events(1);
  const att = fixture.find((e) => e.attachment).attachment;
  const e = JSON.parse(att.body);
  delete e.response.body;
  delete e.request.body;
  delete e.response.status;
  e.started = null;
  att.body = JSON.stringify(e);
  fixture.forEach((e) => malformed.consume(e));
  assert.equal(malformed.finish().summary.calls, 5);
  assert.equal(
    malformed.finish().scenarios[0].attempts[0].calls[0].response.status,
    null,
  );
  const empty = new MessageCollector();
  fs.writeFileSync(path.join(base, "empty.html"), renderReport(empty.finish()));
  // Reproduce a real abruptly interrupted run, then explicitly recover from its partial Messages file.
  const { run } = require("../scripts/run.cjs");
  const interrupted = await run("interrupt", {
    validation: true,
    workers: 0,
    interruptMs: 1800,
  });
  const recovery = new MessageCollector();
  const source = path.join(interrupted.out, "messages.ndjson");
  if (fs.existsSync(source))
    for (const line of fs
      .readFileSync(source, "utf8")
      .split("\n")
      .filter(Boolean)) {
      try {
        recovery.consume(JSON.parse(line));
      } catch {
        recovery.consume({
          parseError: { source: {}, message: "Truncated message line" },
        });
      }
    }
  const partial = recovery.finish();
  assert.equal(partial.run.status, "UNKNOWN");
  assert(partial.warnings.length);
  fs.writeFileSync(
    path.join(interrupted.out, "recovered.html"),
    renderReport(partial),
  );
  fs.writeFileSync(
    "../../work/cucumber-testing/validation/volume-checks.json",
    JSON.stringify(
      {
        volumes: results,
        interrupted: {
          exit: interrupted.code,
          scenarios: partial.scenarios.length,
          calls: partial.summary.calls,
          pending: partial.scenarios
            .flatMap((s) => s.attempts.flatMap((a) => a.calls))
            .filter((c) => c.phase === "started").length,
          mode: "explicit recovery from partial Messages, not a hard-kill final report",
        },
      },
      null,
      2,
    ),
  );
  console.log(results);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
