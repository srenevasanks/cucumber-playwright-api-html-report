const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process");
const packageRoot = path.resolve(__dirname, ".."),
  base = process.argv[3]
    ? path.resolve(process.argv[3])
    : path.resolve(packageRoot, "../../work/cucumber-testing/assertions"),
  tarball = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(
        packageRoot,
        "cucumber-playwright-api-html-report-" +
          JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json")))
            .version +
          ".tgz",
      ),
  out = path.join(base, "isolated-" + Date.now());
fs.mkdirSync(out, { recursive: true });
async function command(root, label, exe, args, expected = 0, env = {}) {
  let log = "";
  const code = await new Promise((resolve, reject) => {
    const p = spawn(exe, args, {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    p.stdout.on("data", (b) => (log += b));
    p.stderr.on("data", (b) => (log += b));
    p.on("error", reject);
    p.on("exit", resolve);
  });
  fs.writeFileSync(path.join(out, label + ".txt"), log);
  assert.equal(code, expected, log);
  return log;
}
const npm = (root, label, args) =>
  command(
    root,
    label,
    process.platform === "win32" ? process.env.ComSpec : "npm",
    process.platform === "win32"
      ? ["/d", "/s", "/c", "npm " + args.join(" ")]
      : args,
  );

function model(file) {
  return JSON.parse(
    fs
      .readFileSync(file, "utf8")
      .split('<script id="report-data" type="application/json">')[1]
      .split("</script>")[0],
  );
}
const feature = `@verify
Feature: Real automatic assertion evidence
 Scenario: Readable data and two distinct responses
  When I obtain responses
  Then ordinary response values are checked later
 Scenario: Failed HTTP status
  When I obtain responses
  Then a status assertion genuinely fails
 Scenario: Failed JSON field
  When I obtain responses
  Then a JSON assertion genuinely fails
 Scenario: Sensitive failed assertion
  When I obtain responses
  Then a sensitive assertion genuinely fails
 @cleanupFailure
 Scenario: Genuine hook failure
  When I obtain responses
 @noapi
 Scenario: Failure without HTTP
  Then a standalone assertion genuinely fails
 @recover
 Scenario: Retry evidence
  When I obtain responses
  Then an assertion recovers on retry
`;
const business = `
let retried=false;
BeforeAll(function(){if(this.parameters.application!==true)throw Error('parameters changed')});
AfterAll(function(){});
Before({name:'Initialize automatic API evidence'},async function(){this.api=await request.newContext({baseURL:process.env.API_URL})});
After({name:'Finalize automatic API evidence'},async function(){await this.api?.dispose()});
After({tags:'@cleanupFailure',name:'Project failing cleanup'},function(){throw Error('Real cleanup failure')});
When('I obtain responses',async function(){this.first=await this.api.get('/data');this.payload=await this.first.json();this.nested=this.payload.product;this.second=await this.api.get('/other')});
Then('ordinary response values are checked later',async function(){
 assert.equal(this.first.status(),200);assert.equal(this.second.status(),202);
 assert.equal((await this.first.json()).role,'operator');
 assert.equal(this.payload.description,'A useful desk lamp');
 assert.equal(this.payload.error,'quantity must be positive');
 assert.equal(this.nested.name,'Reading lamp');
 assert.deepEqual((await this.first.json()).items,['lamp','desk']);
 const field='password';assert.equal((await this.first.json())[field],'PASSWORD_PRIVATE');
 strictEqual((await this.first.json()).sessionToken,'SESSION_PRIVATE');
 const p=Promise.resolve(7);assert.equal(p,p);
 const order=[];const actual=()=>{order.push('actual');return 200};const expected=()=>{order.push('expected');return 200};assert.equal(actual(),expected());assert.deepEqual(order,['actual','expected']);
 ${""}
});
Then('a status assertion genuinely fails',function(){assert.equal(this.first.status(),201,'Native status failure')});
Then('a JSON assertion genuinely fails',async function(){assert.equal((await this.first.json()).value,999,'Native value failure')});
Then('a sensitive assertion genuinely fails',async function(){assert.equal((await this.first.json()).token,'EXPECTED_TOKEN_PRIVATE','Sensitive original failure')});
Then('a standalone assertion genuinely fails',function(){assert.equal(2,3,'Native no API failure')});
Then('an assertion recovers on retry',async function(){const expected=retried?7:999;retried=true;assert.equal((await this.first.json()).value,expected,'Native retry failure')});
`;
function native(file) {
  const events = fs
      .readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse),
    pickles = new Map(
      events.filter((e) => e.pickle).map((e) => [e.pickle.id, e.pickle.name]),
    ),
    cases = new Map(
      events.filter((e) => e.testCase).map((e) => [e.testCase.id, e.testCase]),
    ),
    starts = events
      .filter((e) => e.testCaseStarted)
      .map((e) => e.testCaseStarted);
  return {
    events,
    starts,
    rows: starts
      .map((s) => ({
        name: pickles.get(cases.get(s.testCaseId).pickleId),
        attempt: s.attempt,
        status: events
          .filter((e) => e.testStepFinished?.testCaseStartedId === s.id)
          .some((e) => e.testStepFinished.testStepResult.status === "FAILED")
          ? "FAILED"
          : "PASSED",
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.attempt - b.attempt),
  };
}
(async () => {
  const { structured, headers, safeURL } = await import("../dist/safety.js");
  assert.deepEqual(
    structured({
      name: "Reading lamp",
      description: "A useful desk lamp",
      role: "operator",
      message: "Validation failed",
      error: "quantity must be positive",
      password: "P",
      access: "A",
      sessionToken: "S",
      apiKey: "K",
      nested: { token: "T" },
    }),
    {
      name: "Reading lamp",
      description: "A useful desk lamp",
      role: "operator",
      message: "Validation failed",
      error: "quantity must be positive",
      password: "[REDACTED]",
      access: "[REDACTED]",
      sessionToken: "[REDACTED]",
      apiKey: "[REDACTED]",
      nested: { token: "[REDACTED]" },
    },
  );
  assert.equal(
    headers({
      "x-api": "inventory",
      authorization: "Bearer PRIVATE",
      "set-cookie": "session=PRIVATE",
    })["x-api"],
    "inventory",
  );
  assert(
    !JSON.stringify(
      safeURL("http://localhost/items?q=lamp&token=PRIVATE"),
    ).includes("PRIVATE"),
  );
  const server = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.statusCode = req.url === "/other" ? 202 : 200;
    res.end(
      JSON.stringify({
        value: 7,
        role: "operator",
        description: "A useful desk lamp",
        error: "quantity must be positive",
        product: { name: "Reading lamp" },
        items: ["lamp", "desk"],
        password: "PASSWORD_PRIVATE",
        token: "TOKEN_PRIVATE",
        access: "ACCESS_PRIVATE",
        sessionToken: "SESSION_PRIVATE",
        apiKey: "KEY_PRIVATE",
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://127.0.0.1:" + server.address().port,
    results = [];
  try {
    for (const style of ["commonjs", "esm-playwright"]) {
      const root = path.join(out, style);
      fs.mkdirSync(path.join(root, "features"), { recursive: true });
      fs.mkdirSync(path.join(root, "support"));
      const ext = style === "commonjs" ? "cjs" : "mjs";
      fs.writeFileSync(
        path.join(root, "package.json"),
        JSON.stringify({
          name: "automatic-assertion-verification",
          private: true,
          type: style === "commonjs" ? "commonjs" : "module",
          devDependencies: {
            "@cucumber/cucumber": "13.3.0",
            playwright: "1.65.1",
            ...(style === "commonjs" ? {} : { "@playwright/test": "1.65.1" }),
          },
        }),
      );
      fs.writeFileSync(path.join(root, "features/evidence.feature"), feature);
      const config = {
        paths: ["features/*.feature"],
        [ext === "cjs" ? "require" : "import"]: ["support/*." + ext],
        format: ["summary"],
        publish: false,
        worldParameters: { application: true },
        retry: 1,
        retryTagFilter: "@recover",
        parallel: 2,
      };
      fs.writeFileSync(
        path.join(root, "cucumber." + ext),
        ext === "cjs"
          ? "module.exports={default:" + JSON.stringify(config) + "};"
          : "export default " + JSON.stringify(config) + ";",
      );
      const imports =
        ext === "cjs"
          ? `const{Before,After,BeforeAll,AfterAll,When,Then}=require('@cucumber/cucumber');const{request}=require('playwright');const assert=require('node:assert/strict');const{strictEqual}=require('node:assert');`
          : `import{Before,After,BeforeAll,AfterAll,When,Then}from'@cucumber/cucumber';import{request,expect}from'@playwright/test';import assert from'node:assert/strict';import{strictEqual}from'node:assert';`;
      let source = imports + business;
      if (ext === "mjs")
        source = source
          .replace(
            " assert.equal(this.first.status(),200);assert.equal(this.second.status(),202);",
            " expect(this.first.status()).toBe(200);expect(this.second.status()).not.toBe(200);",
          )
          .replace(
            "assert.equal((await this.first.json()).value,999,'Native value failure')",
            "expect((await this.first.json()).value).toBe(999)",
          )
          .replace(
            "assert.equal((await this.first.json()).token,'EXPECTED_TOKEN_PRIVATE','Sensitive original failure')",
            "assert.deepEqual(await this.first.json(),{token:'EXPECTED_TOKEN_PRIVATE'},'Sensitive deep object failure')",
          );
      fs.writeFileSync(path.join(root, "support/steps." + ext), source);
      await npm(root, style + "-baseline-install", [
        "install",
        "--no-audit",
        "--no-fund",
      ]);
      const cucumber = path.join(
        root,
        "node_modules/@cucumber/cucumber/bin/cucumber.js",
      );
      const execute = async (phase) => {
        const target = path.join(out, style + "-" + phase + ".ndjson");
        await command(
          root,
          style + "-" + phase,
          process.execPath,
          [
            cucumber,
            "--tags",
            "@verify",
            "--format",
            "message:" + path.relative(root, target).replaceAll("\\", "/"),
          ],
          1,
          { API_URL: url },
        );
        return native(target);
      };
      const before = await execute("before");
      if (style === "commonjs" && process.argv[4]) {
        const previous = path.resolve(process.argv[4]);
        await npm(root, style + "-old-package-install", [
          "install",
          "--save-dev",
          previous,
          "--no-audit",
          "--no-fund",
        ]);
        await command(root, style + "-old-setup", process.execPath, [
          path.join(
            root,
            "node_modules/cucumber-playwright-api-html-report/dist/cli.js",
          ),
          "setup",
          "--yes",
          "--diagnostic-errors",
        ]);
      }
      await npm(root, style + "-reporter-install", [
        "install",
        "--save-dev",
        tarball,
        "--no-audit",
        "--no-fund",
      ]);
      const cli = path.join(
        root,
        "node_modules/cucumber-playwright-api-html-report/dist/cli.js",
      );
      await command(root, style + "-setup", process.execPath, [
        cli,
        "setup",
        "--yes",
        "--diagnostic-errors",
      ]);
      const repeated = await command(
        root,
        style + "-idempotence",
        process.execPath,
        [cli, "setup", "--yes"],
      );
      assert(repeated.includes("Already configured"));
      const after = await execute("after");
      assert.deepEqual(after.rows, before.rows);
      const files = fs.readdirSync(path.join(root, "reports"));
      assert.equal(files.length, 1);
      const file = path.join(root, "reports", files[0]),
        m = model(file);
      assert.equal(m.scenarios.length, 7);
      assert.equal(m.summary.calls, 14);
      const assertions = m.scenarios.flatMap((s) =>
        s.attempts.flatMap((a) => a.assertions),
      );
      assert.equal(assertions.filter((a) => !a.passed).length, 5);
      assert(
        assertions.some(
          (a) => a.expected === 999 && a.actual === 7 && !a.passed,
        ),
      );
      assert(
        assertions.some(
          (a) => a.expected === 201 && a.actual === 200 && !a.passed,
        ),
      );
      assert(
        assertions.some(
          (a) =>
            a.actual === "Reading lamp" &&
            a.subject === "$.product.name" &&
            a.passed,
        ),
      );
      assert(
        assertions.some(
          (a) =>
            JSON.stringify(a.actual).includes("[REDACTED]") &&
            JSON.stringify(a.expected).includes("[REDACTED]") &&
            !a.passed,
        ),
      );
      for (const s of m.scenarios)
        for (const at of s.attempts) {
          for (const v of at.assertions) {
            const owner = at.steps.find((st) =>
              st.assertions.some((x) => x.id === v.id),
            );
            assert(owner);
            assert(
              after.events.some(
                (e) =>
                  e.attachment?.testStepId === owner.id &&
                  e.attachment.testCaseStartedId === at.id &&
                  JSON.parse(e.attachment.body).id === v.id,
              ),
            );
            if (v.callId) {
              const call = at.calls.find((c) => c.id === v.callId);
              assert(call);
              assert(
                call.url.endsWith(
                  v.actual === 202 || v.description === "not.toBe"
                    ? "/other"
                    : "/data",
                ),
              );
            }
          }
          assert.equal(
            at.steps.filter((st) => st.kind === "hook").length,
            s.name === "Genuine hook failure" ? 3 : 2,
          );
          assert(!at.steps.some((st) => st.source?.includes("auto-bootstrap")));
        }
      assert.equal(m.runHooks.length, 4);
      assert(
        m.scenarios.some((s) =>
          s.attempts.some((at) =>
            at.steps.some(
              (st) =>
                st.text === "Project failing cleanup" && st.status === "FAILED",
            ),
          ),
        ),
      );
      const html = fs.readFileSync(file, "utf8");
      for (const secret of [
        "PASSWORD_PRIVATE",
        "TOKEN_PRIVATE",
        "EXPECTED_TOKEN_PRIVATE",
        "ACCESS_PRIVATE",
        "SESSION_PRIVATE",
        "KEY_PRIVATE",
      ])
        assert(!html.includes(secret), secret);
      for (const text of [
        "Reading lamp",
        "A useful desk lamp",
        "quantity must be positive",
        "operator",
      ])
        assert(html.includes(text));
      results.push({
        style,
        status: "PASSED",
        report: file,
        scenarios: m.scenarios.length,
        attempts: m.summary.attempts,
        calls: m.summary.calls,
        assertions: assertions.length,
        failedAssertions: 5,
        nativeBeforeAfterIdentical: true,
        realRunHooks: m.runHooks.length,
        realHookNamesPreserved: true,
      });
    }
  } finally {
    server.close();
  }
  fs.writeFileSync(
    path.join(base, "isolated-results.json"),
    JSON.stringify({ out, results }, null, 2),
  );
  console.log(JSON.stringify(results, null, 2));
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
