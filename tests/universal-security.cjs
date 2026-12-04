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
  const mixed = transformAssertions(
    "mixed.ts",
    "import {strictEqual} from 'node:assert';strictEqual(first.status()+second.status(),400)",
  );
  assert(mixed.includes("Multiple response operands"));
  assert(
    !mixed.includes(".assertion(first,"),
    "multi-response expressions cannot be attributed to one response",
  );
  const { cleanText } = await import("../dist/safety.js");
  for (const value of [
    "<token><token>inner-private</token>tail-private</token>",
    '<token value="attribute-private"/>',
    String.raw`{"token":"escaped\"quote-private"}`,
    "<root>" +
      Array.from({ length: 300 }, () => "<token>batch-private</token>").join(
        "",
      ) +
      "</root>",
  ]) {
    const result = cleanText(value);
    for (const secret of [
      "inner-private",
      "tail-private",
      "attribute-private",
      "quote-private",
      "batch-private",
    ])
      assert(
        !result.includes(secret),
        "credential content cannot survive nested/escaped/limited sanitization",
      );
  }
  assert(
    !cleanText("<пароль>unicode-private</пароль>", {
      sensitiveKeys: ["пароль"],
    }).includes("unicode-private"),
  );
  for (const unsafe of [
    "<root><token>xml-private-value</token></root>",
    '<root password="quoted private value"/>',
    "<secret><value>nested-private</value></secret>",
    "<token>truncated-private",
    '{"token":"quoted private value"}',
    "{'password': 'quoted private value'}",
  ]) {
    const safe = cleanText(unsafe);
    for (const value of [
      "xml-private-value",
      "quoted private value",
      "nested-private",
      "truncated-private",
    ])
      assert(!safe.includes(value), "XML credential content must not leak");
  }
  const { transformExecutionScopes } =
    await import("../dist/execution-scope-transform.js");
  const scopedBdd = transformExecutionScopes(
    "bdd-hook-scopes.ts",
    "import {createBdd} from 'playwright-bdd'; const {Before:setup,BeforeStep:before,AfterStep}=createBdd(); setup(async({})=>{}); before({tags:'@smoke'},async({})=>{}); AfterStep({name:'original name'},async({$test:runner})=>{}); createBdd().After(async({})=>{});",
  );
  assert(scopedBdd.includes("withBddStepHookScope"));
  for (const phase of [
    "BDD_BEFORE",
    "BDD_BEFORE_STEP",
    "BDD_AFTER_STEP",
    "BDD_AFTER",
  ])
    assert(
      scopedBdd.includes('"' + phase + '"'),
      "BDD binding keeps its actual hook type",
    );
  assert(scopedBdd.includes("original name") && scopedBdd.includes("@smoke"));
  assert(
    scopedBdd.includes("runner"),
    "existing public $test alias is retained",
  );
  const methods = transformExecutionScopes(
    "method-fixtures.ts",
    "import {test} from '@playwright/test';const derived=test.extend({'client':[async({},use)=>{await use('client')},{scope:'worker'}],async local({},use){await use('local')}})",
  );
  assert.equal((methods.match(/\.withFixtureInfoScope\(/g) ?? []).length, 2);
  assert(methods.includes("async local("));
  assert(
    methods.includes('"Fixture client"'),
    "quoted keys use the public native fixture name",
  );
  const scoped = transformExecutionScopes(
    "scope-regression.ts",
    "import {test} from '@playwright/test'; function unrelated(test){test('plain',()=>42)} test('real',async()=>{});",
  );
  assert(
    scoped.includes("test('plain',()=>42)"),
    "shadowed ordinary helper remains unchanged",
  );
  assert.equal(
    (scoped.match(/withTestInfoScope/g) || []).length,
    1,
    "only the actual public runner binding is scoped",
  );
  assert.throws(
    () =>
      transformExecutionScopes(
        "opaque-regression.ts",
        "import {test} from '@playwright/test'; const callback=async()=>{};test('opaque',callback)",
      ),
    /opaque callbacks/,
  );
  const bddNamespace = transformExecutionScopes(
    "bdd-namespace-regression.mjs",
    "import sdk from 'playwright-bdd'; const {createBdd}=sdk; const {Given}=createBdd(); Given('a step',async({request})=>{await request.get('/real')});",
  );
  assert(
    bddNamespace.includes("withTestInfoScope"),
    "BDD namespace factory callbacks retain TestInfo scope",
  );
  assert(
    bddNamespace.includes("$testInfo"),
    "BDD callback requests public TestInfo fixture",
  );
  const namespace = transformAssertions(
    "namespace.ts",
    "import * as sdk from '@playwright/test';sdk.expect(7).toBe(7)",
  );
  assert(namespace.includes("cucumber-playwright-api-html-report/assertions"));
  const scope = await import("../dist/execution-scope.js");
  const { currentRecorder } = await import("../dist/runtime-scope.js");
  const first = {},
    second = {},
    one = {},
    two = {};
  scope.enterNativeTest(first, one);
  scope.enterNativeTest(second, two);
  let finish;
  const gate = new Promise((resolve) => {
    finish = resolve;
  });
  const late = scope.withTestInfoScope(first, async () => {
    assert.equal(scope.nativeScopedRecorder(), one);
    await gate;
    assert.equal(
      scope.nativeScopedRecorder(),
      null,
      "closed native scope blocks provider fallthrough",
    );
    return currentRecorder();
  });
  scope.leaveNativeTest(first);
  await scope.withTestInfoScope(second, async () => {
    finish();
    assert.equal(
      await late,
      undefined,
      "closed async test scope cannot borrow the current test recorder",
    );
    assert.equal(scope.nativeScopedRecorder(), two);
  });
  scope.leaveNativeTest(second);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "api-report-security-"));
  const fixtureFile = path.join(out, "fixture.cjs"),
    testFile = path.join(out, "fixture.spec.cjs");
  fs.writeFileSync(
    fixtureFile,
    "const {test:base}=require('@playwright/test');const test=exports.test=base.extend({});",
  );
  const testText =
    "const {test}=require('./fixture.cjs');test('real',async()=>{});";
  fs.writeFileSync(testFile, testText);
  const { setScopeSourceFiles } =
    await import("../dist/execution-scope-transform.js");
  setScopeSourceFiles([fixtureFile, testFile]);
  assert(
    transformExecutionScopes(testFile, testText).includes("withTestInfoScope"),
    "chained CommonJS exported native fixture keeps test callback scope",
  );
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
    expectedStatus: "failed",
    outcome: () => "unexpected",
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
    status: "timedOut",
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
  assert(html.includes("Test attempt durations · sum"));
  assert(
    html.includes(
      "Attempt durations use native results; run time is wall time.",
    ),
  );
  assert(!/Scenario\s+duration is summed step\/hook duration/.test(html));
  assert.equal(model.run.status, "FAILED");
  assert.equal(model.run.started, start.getTime());
  assert.equal(
    model.scenarios[0].status,
    "FAILED",
    "expected-failure annotation cannot hide a native unexpected timeout",
  );
  assert.equal(model.scenarios[0].attempts[0].assertions[0].callId, undefined);
  assert(model.scenarios[0].attempts[0].steps.some((s) => s.error));
  assert(model.warnings.includes("Malformed API evidence omitted"));
  assert(model.warnings.some((w) => w.includes("Capture limits")));
  const { writeExecutionReport, executionIdentity } =
    await import("../dist/output.js");
  const shared = fs.mkdtempSync(
    path.join(os.tmpdir(), "api-shared-report-output-"),
  );
  const sharedReports = path.join(shared, "reports");
  fs.mkdirSync(sharedReports);
  const other =
    "<html><title>Unrelated reporter</title><p>original bytes</p></html>";
  fs.writeFileSync(path.join(sharedReports, "existing.html"), other);
  fs.mkdirSync(path.join(sharedReports, "user-folder.html"));
  fs.writeFileSync(
    path.join(sharedReports, "user-folder.html", "keep.txt"),
    "keep original folder",
  );
  fs.writeFileSync(path.join(sharedReports, "old-owned.html"), html);
  const legacyHtml = html
    .replace(
      "<title>Cucumber + Playwright API Report</title>",
      "<title>Cucumber + Playwright Report</title>",
    )
    .replace(
      '"cucumber-playwright-api-html-report.theme"',
      '"cucumber-playwright-report.theme"',
    );
  fs.writeFileSync(path.join(sharedReports, "legacy-owned.html"), legacyHtml);
  const current = writeExecutionReport(
    sharedReports,
    executionIdentity(null, "unit"),
    () => html,
    true,
  );
  assert.equal(
    fs.readFileSync(path.join(sharedReports, "existing.html"), "utf8"),
    other,
    "unrelated HTML stays at its original path",
  );
  assert.equal(
    fs.readFileSync(
      path.join(sharedReports, "user-folder.html", "keep.txt"),
      "utf8",
    ),
    "keep original folder",
    "a directory ending .html is never archived",
  );
  assert.equal(
    fs.readFileSync(
      path.join(shared, "report-history", "old-owned.html"),
      "utf8",
    ),
    html,
    "only positively identified previous reporter HTML is archived",
  );
  assert(fs.existsSync(path.join(sharedReports, current)));
  assert(!fs.existsSync(path.join(shared, "report-history", "existing.html")));
  assert.equal(
    fs.readFileSync(
      path.join(shared, "report-history", "legacy-owned.html"),
      "utf8",
    ),
    legacyHtml,
    "known legacy product output is archived without changing its bytes",
  );
  console.log(
    "Native attachment validation, limits, second-pass redaction, unlinked assertions, error privacy, shadowed bindings: PASSED",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
