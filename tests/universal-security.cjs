const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
(async () => {
  const { default: Reporter } = await import("../dist/playwright-reporter.js");
  const { MIME } = await import("../dist/capture.js");
  const { transformAssertions } =
    await import("../dist/assertion-transform.js");
  const bdd = await import("../dist/playwright-bdd-adapter.js");
  assert.equal(
    bdd.default.createBdd,
    bdd.createBdd,
    "BDD default namespace preserves the instrumented API",
  );
  const cucumber = await import("../dist/cucumber-adapter.js");
  assert.equal(
    require("../dist/cucumber-adapter.cjs").setWorldConstructor,
    cucumber.setWorldConstructor,
    "CommonJS custom World keeps the public wrapper",
  );
  const shadow =
    "import {expect} from '@playwright/test'; function unrelated(expect){expect(7).toBe(7)}";
  assert.equal(transformAssertions("shadow.ts", shadow), shadow);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "api-report-security-"));
  const reporter = new Reporter({
    title: "project-policy-secret configured title",
    outputDirectory: out,
    maxRecords: 2,
    maxEvidenceBytes: 65536,
  });
  const test = {
    id: "test",
    title: "project-policy-secret failure without named step",
    tags: [],
    location: { file: "project-policy-secret.spec.js", line: 1 },
    parent: { title: "suite" },
    retries: 0,
  };
  reporter.onBegin(
    {
      projects: [
        {
          metadata: { apiReport: { secretValues: ["project-policy-secret"] } },
        },
      ],
    },
    { allTests: () => [test] },
  );
  const attachment = (value) => ({
    name: "api-evidence:" + value.id + ":complete",
    contentType: MIME,
    body: Buffer.from(JSON.stringify(value)),
  });
  reporter.onTestEnd(test, {
    retry: 0,
    workerIndex: 0,
    status: "failed",
    duration: 1,
    startTime: new Date(),
    steps: [],
    errors: [{ message: "password=diagnostic-secret" }],
    attachments: [
      attachment({
        schema: "cucumber-playwright-evidence",
        version: 1,
        kind: "http",
        id: "http",
        phase: "complete",
        order: 1,
        started: 1,
        elapsed: 1,
        method: "GET",
        url: "http://localhost/ok?token=query-secret",
        request: {
          headers: { authorization: "Bearer request-secret" },
          body: { state: "captured", value: { password: "body-secret" } },
          params: {},
        },
        response: {
          status: 200,
          headers: { "set-cookie": "session=header-secret" },
          body: {
            state: "captured",
            value: { token: "response-secret", value: 7 },
          },
        },
        warnings: [],
        untrusted: "extra-secret",
      }),
      attachment({
        schema: "cucumber-playwright-evidence",
        version: 1,
        kind: "assertion",
        id: "assert",
        callId: "unknown",
        passed: false,
        subject: "$.token",
        expected: "assert-secret",
        actual: "actual-secret",
        untrusted: "extra-secret",
      }),
      { name: "malformed", contentType: MIME, body: Buffer.from("{") },
      attachment({
        schema: "cucumber-playwright-evidence",
        version: 1,
        kind: "warning",
        message: "Evidence attachment exceeded limit",
      }),
      { name: "oversized", contentType: MIME, body: Buffer.alloc(70000, 32) },
    ],
  });
  const start = new Date("2026-01-01T00:00:00Z");
  reporter.onEnd({ status: "timedout", duration: 1, startTime: start });
  const html = fs.readFileSync(
    path.join(
      out,
      fs.readdirSync(out).find((f) => f.endsWith(".html")),
    ),
    "utf8",
  );
  for (const v of [
    "diagnostic-secret",
    "query-secret",
    "request-secret",
    "body-secret",
    "header-secret",
    "response-secret",
    "extra-secret",
    "assert-secret",
    "actual-secret",
    "project-policy-secret",
  ])
    assert(!html.includes(v), v);
  const model = JSON.parse(
    html
      .split('<script id="report-data" type="application/json">')[1]
      .split("</script>")[0],
  );
  assert.equal(model.summary.calls, 1);
  assert.equal(model.run.status, "FAILED");
  assert.equal(model.run.started, start.getTime());
  assert.equal(model.scenarios[0].attempts[0].assertions[0].callId, undefined);
  assert(model.scenarios[0].attempts[0].steps.some((s) => s.error));
  assert(model.warnings.includes("Malformed API evidence omitted"));
  assert(model.warnings.some((w) => w.includes("Capture limits")));
  console.log(
    "Native attachment validation, limits, second-pass redaction, unlinked assertions, error privacy, shadowed bindings: PASSED",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
