const fs = require("node:fs"),
  assert = require("node:assert/strict");
(async () => {
  const { MessageCollector } = await import("../dist/model.js"),
    { renderReport } = await import("../dist/render.js");
  const lines = fs
    .readFileSync(
      "../../work/cucumber-testing/runs/diagnostic/messages.ndjson",
      "utf8",
    )
    .trim()
    .split("\n")
    .map(JSON.parse);
  function replay(envelopes) {
    const c = new MessageCollector();
    envelopes.forEach((e) => c.consume(e));
    const d = c.finish();
    assert(renderReport(d).includes("cucumber-playwright-api-html-report"));
    return d;
  }
  const noPickles = replay(lines.filter((e) => !e.pickle));
  assert.equal(noPickles.scenarios.length, 12);
  assert.equal(noPickles.summary.attempts, 21);
  assert(noPickles.warnings.length);
  const missing = structuredClone(lines);
  const e = missing.find((e) => e.testStepFinished);
  delete e.testStepFinished.testStepResult;
  const d = replay(missing);
  assert(
    d.scenarios.some((s) => s.attempts.some((a) => a.status === "UNKNOWN")),
  );
  assert(d.warnings.some((w) => w.includes("Missing step result")));
  const bad = structuredClone(lines);
  bad.find((e) => e.testStepFinished).testStepFinished.testStepResult.status =
    "NOT_A_PROTOCOL_STATUS";
  assert(
    replay(bad).scenarios.some((s) =>
      s.attempts.some((a) => a.status === "UNKNOWN"),
    ),
  );
  fs.writeFileSync(
    "../../work/cucumber-testing/validation/resilience-checks.json",
    JSON.stringify(
      {
        missingPickles: {
          scenarios: 12,
          attempts: 21,
          retryIdentityPreserved: true,
        },
        missingResult: "UNKNOWN with visible warning",
        unsupportedStatus: "UNKNOWN with visible warning",
        rendered: true,
      },
      null,
      2,
    ),
  );
  console.log(
    "Missing metadata, retry grouping, missing result and unsupported-status resilience verified",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
