/* Independent, baseline-first tarball consumers. No imports of repository runtime source. */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const pkg = "cucumber-playwright-api-html-report";
const kind = process.env.VERIFY_FRAMEWORK || "playwright";
const pw = process.env.VERIFY_PW || "1.65.1";
const cuc = process.env.VERIFY_CUCUMBER || "13.3.0";
const bdd = process.env.VERIFY_BDD || "9.2.1";
const esm = process.env.VERIFY_MODULE === "esm";
const ts = process.env.VERIFY_LANGUAGE === "ts";
const custom = process.env.VERIFY_CUSTOM === "1";
const projects = kind === "playwright" && process.env.VERIFY_PROJECTS === "1";
const tar = path.resolve(process.argv[2] || "");
assert(fs.statSync(tar).isFile(), "Pass the built npm tarball");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "api-report-consumer-"));
const write = (f, s) => {
  fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
  fs.writeFileSync(path.join(root, f), s);
};
const extension = ts ? (esm ? "mts" : "ts") : esm ? "mjs" : "cjs";
const imp = (names, from) =>
  esm && from === "playwright-bdd"
    ? `import BddSdk from '${from}';const ${names.replace(/ as /g, ": ")}=BddSdk;\n`
    : esm || ts
      ? `import ${names} from '${from}';\n`
      : `const ${names.replace(/ as /g, ": ")}=require('${from}');\n`;
const exported = (s) => (esm ? "export default " + s : "module.exports=" + s);
async function run(command, args, expected = 0, env = {}) {
  const logname = `${String(run.n++).padStart(2, "0")}-${path.basename(command)}.log`;
  const windowsNpm = process.platform === "win32" && command === "npm";
  const child = spawn(
    windowsNpm ? process.execPath : command,
    windowsNpm
      ? [
          process.env.npm_execpath ||
            path.join(
              path.dirname(process.execPath),
              "node_modules/npm/bin/npm-cli.js",
            ),
          ...args,
        ]
      : args,
    {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const code = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  write("logs/" + logname, output);
  assert(
    (Array.isArray(expected) ? expected : [expected]).includes(code),
    `${command} ${args.join(" ")}\n${output}\nConsumer: ${root}`,
  );
  return output;
}
run.n = 0;
const node = (file, args = [], expected = 0, env = {}) =>
  run(process.execPath, [file, ...args], expected, env);
const bin = (module, file) => path.join(root, "node_modules", module, file);
const cli = (args, expected = 0) =>
  node(bin(pkg, "dist/cli.js"), args, expected);
function reportPath() {
  const existing = path.join(root, "reports", "existing-reporter.html");
  assert(
    fs.statSync(existing).size > 0,
    "existing reporter HTML stays at its configured path",
  );
  if (kind !== "cucumber")
    assert.equal(
      fs.readFileSync(existing, "utf8"),
      "<!doctype html><title>Existing reporter</title><p>Preserved output</p>",
    );
  const history = path.join(root, "report-history");
  assert(
    !fs.existsSync(history) ||
      !fs
        .readdirSync(history)
        .some((f) => /^existing-reporter(?:_\d+)?\.html$/.test(f)),
    "other reporters' HTML is never moved into this reporter's history",
  );
  const files = fs
    .readdirSync(path.join(root, "reports"))
    .filter((f) => f.endsWith(".html") && f !== "existing-reporter.html");
  assert.equal(
    files.length,
    1,
    "one current HTML from this reporter; existing reporters remain intact",
  );
  return path.join(root, "reports", files[0]);
}
function model() {
  const html = fs.readFileSync(reportPath(), "utf8");
  return {
    html,
    data: JSON.parse(
      html
        .split('<script id="report-data" type="application/json">')[1]
        .split("</script>")[0],
    ),
  };
}
function snapshot(files) {
  return Object.fromEntries(
    files.map((f) => [f, fs.readFileSync(path.join(root, f), "utf8")]),
  );
}
async function main() {
  console.log(
    "Consumer:",
    root,
    JSON.stringify({ kind, pw, cuc, bdd, esm, ts, custom }),
  );
  const server = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.setHeader("set-cookie", "session=server-secret-value");
    res.statusCode = req.url.startsWith("/missing") ? 404 : 200;
    res.end(
      JSON.stringify({
        value: 7,
        token: "server-secret-value",
        path: req.url.split("?")[0],
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    write(
      "package.json",
      JSON.stringify({
        name: "independent-" + kind,
        version: "1.0.0",
        private: true,
        type: esm ? "module" : "commonjs",
        devDependencies:
          kind === "cucumber"
            ? { "@cucumber/cucumber": cuc, playwright: pw }
            : {
                "@playwright/test": pw,
                ...(kind === "playwright-bdd" ? { "playwright-bdd": bdd } : {}),
              },
      }),
    );
    const native = kind !== "cucumber";
    if (native) {
      write(
        "sentinel.cjs",
        `const fs=require('node:fs');module.exports=class{rows=[];onTestEnd(t,r){this.rows.push({t,r})}onEnd(){const rows=this.rows.map(({t,r})=>({name:t.title,status:r.status,retry:r.retry,outcome:t.outcome(),expectedStatus:t.expectedStatus}));fs.writeFileSync('native-results.json',JSON.stringify(rows.sort((a,b)=>(a.name+a.retry).localeCompare(b.name+b.retry))));fs.mkdirSync('reports',{recursive:true});fs.writeFileSync('reports/existing-reporter.html','<!doctype html><title>Existing reporter</title><p>Preserved output</p>')}}`,
      );
      let config = `{testDir:'./spec',fullyParallel:true,workers:2,retries:1,reporter:[['./sentinel.cjs']],use:{baseURL:${JSON.stringify(base)},extraHTTPHeaders:{authorization:'Bearer client-secret-value'}}}`;
      if (projects)
        config = config.replace(
          "testDir:",
          "projects:[{name:'client-a'},{name:'client-b'}],testDir:",
        );
      if (kind === "playwright") {
        write("playwright.config." + (esm ? "mjs" : "cjs"), exported(config));
        write(
          "clients/service." + extension,
          imp("{ request }", "playwright") +
            `export async function isolated(base${ts ? ": string" : ""}){const c=await request.newContext();try{return await c.get(base+'/custom')}finally{await c.dispose()}}`.replace(
              "export ",
              esm || ts ? "export " : "",
            ) +
            (!esm && !ts ? "\nexports.isolated=isolated;" : ""),
        );
        write(
          "spec/api.spec." + extension,
          (!esm && !ts
            ? "const test=require('@playwright/test');const expect=test.expect;\n"
            : imp("{ test, expect }", "@playwright/test")) +
            imp("{ request as sharedRequest }", "@playwright/test") +
            imp("{ isolated }", "../clients/service." + extension) +
            `
test.beforeEach(async({request})=>{await request.get('/before')});
test.afterEach(async({request})=>{await request.get('/after')});
test('concurrent calls',async({request})=>{await test.step('parallel API step',async()=>{const [a,b]=await Promise.all([request.get('/a?token=query-secret-value'),request.post('/b',{data:{password:'body-secret-value'}})]);expect(a.status()).toBe(200);const data=await b.json();expect(data.value).toBe(7);})});
test('custom client',async()=>{const r=await isolated(${JSON.stringify(base)});expect(r.status()).toBe(200)});
test('expected 404',async({request})=>{const r=await request.get('/missing');expect(r.status()).toBe(404)});
test('transport error',async({request})=>{try{await request.get('http://127.0.0.1:1/unreachable',{timeout:1000})}catch(e){expect(Boolean(e)).toBe(true)}});
test('retry recovery',async({request},info)=>{const r=await request.get('/retry');expect(r.status()).toBe(200);expect(info.retry).toBe(1)});
test('assertion failure',async({request})=>{await test.step('investigate value',async()=>{const r=await request.get('/ok');const data=await r.json();expect(data.value).toBe(999)})});
test('expected failure',async({request})=>{test.fail();const r=await request.get('/expected-failure');const data=await r.json();expect(data.value).toBe(999)});
test.skip('skipped test',async()=>{});
test.describe.serial('asynchronous ownership',()=>{
  let releaseNext${ts ? ": () => void" : ""}=()=>{};
  const nextStarted=new Promise${ts ? "<void>" : ""}(resolve=>{releaseNext=()=>resolve()});
  test('owner ends',async({request})=>{const seed=await request.get('/seed');const data=await seed.json();void nextStarted.then(async()=>{expect(data.value).toBe(7);try{await request.get('/orphan')}catch{}})});
  test('next owner',async({request})=>{releaseNext();await new Promise(resolve=>setTimeout(resolve,25));const r=await request.get('/next');expect(r.status()).toBe(200)});
});
test.describe.serial('shared API client',()=>{
  let shared${ts ? ": import('@playwright/test').APIRequestContext" : ""};
  test.beforeAll(async()=>{shared=await sharedRequest.newContext({baseURL:${JSON.stringify(base)}})});
  test.afterAll(async()=>{await shared.dispose()});
  test('shared BeforeAll context',async()=>{const r=await shared.get('/shared');const data=await r.json();expect(data.value).toBe(7)});
});
`,
        );
        write(
          "support/native." + extension,
          imp("{ test as base }", "@playwright/test") +
            `${esm || ts ? "export const test=" : "const test=exports.test="}base.extend${ts ? '<{service: import("@playwright/test").APIResponse}>' : ""}({service:async({request},use)=>{const r=await request.get('/fixture');await use(r)}});`,
        );
        write(
          "spec/fixture.spec." + extension,
          imp("{ test }", "../support/native." + extension) +
            imp("{ expect }", "@playwright/test") +
            `test('imported native fixture',async({service})=>{expect(service.status()).toBe(200)});`,
        );
      } else {
        const fixturePath = "support/custom." + extension;
        if (custom)
          write(
            fixturePath,
            imp("{ test as base }", "playwright-bdd") +
              `${esm || ts ? "export const test=" : "const test=exports.test="}base.extend${ts ? "<{marker:string}>" : ""}({marker:async({},use)=>{await use('custom-fixture')}});`,
          );
        const importOption = custom ? `,importTestFrom:'./${fixturePath}'` : "";
        config = config.replace(
          "'./spec'",
          'defineBddConfig({features:"features/**/*.feature",steps:["support/**/*.' +
            extension +
            '"]' +
            importOption +
            "})",
        );
        write(
          "playwright.config." + (esm ? "mjs" : "cjs"),
          imp("{ defineBddConfig }", "playwright-bdd") + exported(config),
        );
        write(
          "features/api.feature",
          'Feature: Real BDD API\n  Scenario Outline: value <id>\n    Given an API context\n    When I read "<id>"\n    Then the value is 7\n    Examples:\n      | id |\n      | first |\n      | second |\n  Scenario: retry recovery\n    When the retry condition is checked\n  Scenario: assertion failure\n    Then the value is unexpectedly 999\n',
        );
        write(
          "support/steps." + extension,
          imp("{ createBdd }", "playwright-bdd") +
            imp("{ expect }", "@playwright/test") +
            (custom ? imp("{ test }", "./custom." + extension) : "") +
            `const {Given,When,Then,Before,After}=createBdd(${custom ? "test" : ""});
Before(async({request})=>{await request.get('/before')});
After(async({request})=>{await request.get('/after')});
Given('an API context',async({request${custom ? ",marker" : ""}})=>{${custom ? "expect(marker).toBe('custom-fixture');" : ""}expect(Boolean(request)).toBe(true)});
When('I read {string}',async({request},id)=>{const r=await request.get('/'+id);expect(r.status()).toBe(200)});
Then('the value is 7',async({request})=>{const r=await request.get('/ok');const data=await r.json();expect(data.value).toBe(7)});
When('the retry condition is checked',async({request,$testInfo})=>{await request.get('/retry');expect($testInfo.retry).toBe(1)});
Then('the value is unexpectedly 999',async({request})=>{const r=await request.get('/ok');const data=await r.json();expect(data.value).toBe(999)});`,
        );
      }
    } else {
      write(
        "cucumber." + (esm ? "mjs" : "cjs"),
        (esm ? "export default async()=> (" : "module.exports=") +
          `{default:{paths:['features/**/*.feature'],${esm ? "import" : "require"}:['${ts ? "compiled/support" : "support"}/**/*.${ts ? (esm ? "mjs" : "js") : extension}'],parallel:2,retry:1,format:['summary','json:native-results.json','html:reports/existing-reporter.html']}, smoke:{tags:'@smoke'}}` +
          (esm ? ");" : ";"),
      );
      write(
        "features/api.feature",
        "Feature: Real Cucumber API\n @smoke\n Scenario: first\n  Given a real API context\n  When I read the API\n  Then the value equals 7\n Scenario: second\n  Given a real API context\n  When I read the API\n  Then the value equals 7\n Scenario: retry recovery\n  When a retry condition is checked\n Scenario: failure without HTTP\n  Then a local value is wrong\n",
      );
      write(
        "support/steps." + extension,
        imp("{ Given, When, Then, Before, After }", "@cucumber/cucumber") +
          imp("{ request }", "playwright") +
          imp("assert", "node:assert/strict") +
          imp("fs", "node:fs") +
          `
Before(async function({pickle}){if(pickle.name==='failure without HTTP')return;this.api=await request.newContext({baseURL:${JSON.stringify(base)},extraHTTPHeaders:{authorization:'Bearer client-secret-value'}});await this.api.get('/before')});
Given('a real API context',function(){assert.ok(this.api)});
When('I read the API',async function(){const [a,b]=await Promise.all([this.api.get('/ok?token=query-secret-value'),this.api.post('/other',{data:{password:'body-secret-value'}})]);assert.equal(a.status(),200);this.data=await b.json()});
Then('the value equals 7',function(){assert.equal(this.data.value,7)});
When('a retry condition is checked',async function(){await this.api.get('/retry');const file='retry-count.txt';const n=fs.existsSync(file)?Number(fs.readFileSync(file,'utf8')):0;fs.writeFileSync(file,String(n+1));assert.equal(n%2,1)});
Then('a local value is wrong',function(){assert.equal(7,999)});
After(async function(){if(this.api){await this.api.get('/after');await this.api.dispose()}});`,
      );
    }
    if (ts)
      write(
        "tsconfig.json",
        JSON.stringify({
          compilerOptions: {
            target: "ES2022",
            types: ["node"],
            module: "NodeNext",
            moduleResolution: "NodeNext",
            noEmit: native,
            rootDir: ".",
            outDir: "compiled",
            allowImportingTsExtensions: native,
            esModuleInterop: true,
            skipLibCheck: true,
          },
          include: ["support/**/*", "spec/**/*", "clients/**/*"],
        }),
      );
    if (ts) {
      const p = JSON.parse(fs.readFileSync(path.join(root, "package.json")));
      Object.assign(p.devDependencies, {
        typescript: "6.0.3",
        "@types/node": "24.10.1",
      });
      if (!native) p.scripts = { build: "tsc -p tsconfig.json" };
      write("package.json", JSON.stringify(p));
    }
    await run("npm", ["install", "--no-audit", "--no-fund"]);
    const pristineFiles = [];
    function list(dir = "") {
      for (const x of fs.readdirSync(path.join(root, dir), {
        withFileTypes: true,
      })) {
        if (["node_modules", "logs"].includes(x.name)) continue;
        const f = path.join(dir, x.name);
        if (x.isDirectory()) list(f);
        else pristineFiles.push(f);
      }
    }
    list();
    const original = snapshot(pristineFiles);
    async function execute(extra = [], expectedExit) {
      if (ts && !native) await run("npm", ["run", "build"]);
      if (ts && native)
        await node(bin("typescript", "bin/tsc"), ["-p", "tsconfig.json"]);
      if (kind === "playwright-bdd")
        await node(bin("playwright-bdd", "dist/cli/index.js"), ["test"]);
      return native
        ? node(bin("@playwright/test", "cli.js"), ["test", ...extra], 1)
        : node(
            bin("@cucumber/cucumber", "bin/cucumber.js"),
            extra,
            expectedExit ?? (extra.includes("@smoke") ? 0 : 1),
          );
    }
    fs.mkdirSync(path.join(root, "reports"), { recursive: true });
    const baselineLog = await execute();
    if (!native)
      assert(baselineLog.includes("4 scenarios"), "original terminal summary");
    const baseline = JSON.parse(
      fs.readFileSync(path.join(root, "native-results.json"), "utf8"),
    );
    const profileSelections = [
      ["--profile", "default", "--profile", "smoke"],
      ["-pdefault", "-psmoke"],
    ];
    const profileBaseline = [];
    if (!native)
      for (const selection of profileSelections) {
        await execute(selection, 0);
        profileBaseline.push(
          JSON.parse(
            fs.readFileSync(path.join(root, "native-results.json"), "utf8"),
          )
            .flatMap((f) => f.elements.map((e) => e.name))
            .sort(),
        );
      }
    await run("npm", ["install", "--no-audit", "--no-fund", tar]);
    for (const dep of native
      ? [
          "@playwright/test",
          ...(kind === "playwright-bdd" ? ["playwright-bdd"] : []),
        ]
      : ["@cucumber/cucumber", "playwright"])
      assert.equal(
        JSON.parse(
          fs.readFileSync(path.join(root, "node_modules", dep, "package.json")),
        ).version,
        dep === "@cucumber/cucumber"
          ? cuc
          : dep === "playwright-bdd"
            ? bdd
            : pw,
      );
    if (native)
      assert(
        !fs.existsSync(path.join(root, "node_modules/@cucumber/cucumber")),
        "Cucumber runtime must not be installed",
      );
    await cli(["setup", "--framework", "unknown", "--yes"], 1);
    assert(!fs.existsSync(path.join(root, ".cucumber-api-report/active.json")));
    if (native) {
      const config = "playwright.config." + (esm ? "mjs" : "cjs");
      const saved = fs.readFileSync(path.join(root, config), "utf8");
      const unsupported = exported("()=>({})");
      write(config, unsupported);
      await cli(["setup", "--framework", kind, "--yes"], 1);
      assert.equal(
        fs.readFileSync(path.join(root, config), "utf8"),
        unsupported,
        "unsupported factory restored",
      );
      for (const [f, s] of Object.entries(original))
        if (!["package.json", "package-lock.json", config].includes(f))
          assert.equal(
            fs.readFileSync(path.join(root, f), "utf8"),
            s,
            "failure recovery " + f,
          );
      assert(
        !fs.existsSync(path.join(root, ".cucumber-api-report/active.json")),
      );
      write(config, saved);
    }
    await cli(["setup", "--framework", kind, "--dry-run"]);
    for (const [f, s] of Object.entries(original))
      if (!["package.json", "package-lock.json"].includes(f))
        assert.equal(
          fs.readFileSync(path.join(root, f), "utf8"),
          s,
          "dry-run modified " + f,
        );
    await cli(["setup", "--framework", kind, "--yes"]);
    const state = fs.readFileSync(
      path.join(root, ".cucumber-api-report/active.json"),
      "utf8",
    );
    await cli(["setup", "--framework", kind, "--yes"]);
    assert.equal(
      fs.readFileSync(
        path.join(root, ".cucumber-api-report/active.json"),
        "utf8",
      ),
      state,
    );
    const adaptedLog = await execute();
    if (!native)
      assert(
        adaptedLog.includes("4 scenarios"),
        "original terminal summary preserved",
      );
    const after = JSON.parse(
      fs.readFileSync(path.join(root, "native-results.json"), "utf8"),
    );
    if (native)
      assert.deepEqual(after, baseline, "native runner outcomes changed");
    else {
      const outcomes = (rows) =>
        rows
          .flatMap((f) =>
            f.elements.map((e) =>
              JSON.stringify([
                f.uri,
                e.name,
                e.steps
                  .filter((s) => !s.hidden)
                  .map((s) => [s.keyword, s.name, s.result.status]),
              ]),
            ),
          )
          .sort();
      assert.deepEqual(
        outcomes(after),
        outcomes(baseline),
        "Cucumber scenario identities and original step outcomes",
      );
    }
    if (!native) {
      const hooks = after.flatMap((f) =>
        f.elements.flatMap((e) => e.steps.filter((s) => s.hidden)),
      );
      const originals = baseline.flatMap((f) =>
        f.elements.flatMap((e) => e.steps.filter((s) => s.hidden)),
      );
      assert.equal(
        hooks.length,
        originals.length + 2 * baseline.flatMap((f) => f.elements).length,
        "one initializer and finalizer per scenario",
      );
      assert(hooks.every((s) => s.result.status === "passed"));
    }
    let { data, html } = model();
    if (native) {
      assert(html.includes("Native Playwright results are authoritative"));
      assert(!html.includes("Cucumber Messages are authoritative"));
      assert(!html.includes("Gherkin steps"));
      assert(!html.includes("Cucumber source step failure:"));
    }
    const attempts = data.scenarios.flatMap((s) => s.attempts),
      calls = attempts.flatMap((a) => a.calls),
      assertions = attempts.flatMap((a) => a.assertions);
    assert.equal(
      data.scenarios.length,
      kind === "playwright" ? (projects ? 24 : 12) : 4,
    );
    assert.equal(
      new Set(data.scenarios.map((s) => s.id)).size,
      data.scenarios.length,
      "distinct native scenario/project IDs",
    );
    if (native)
      for (const scenario of data.scenarios)
        assert.equal(
          scenario.status,
          {
            expected: "PASSED",
            flaky: "PASSED",
            skipped: "SKIPPED",
            unexpected: "FAILED",
          }[after.find((row) => row.name === scenario.name).outcome],
          "native framework outcome is authoritative",
        );
    if (projects)
      assert(
        data.scenarios.every((s) =>
          /Native project: client-[ab]/.test(s.description),
        ),
      );
    assert(calls.length > 0);
    assert(assertions.length > 0);
    assert(assertions.some((a) => a.callId));
    assert(
      assertions.some((a) => !a.passed && a.expected === 999 && a.actual === 7),
    );
    assert.equal(
      data.scenarios.find((s) => s.name === "retry recovery").attempts.length,
      2,
    );
    if (kind === "cucumber")
      assert.equal(
        data.scenarios
          .find((s) => s.name === "failure without HTTP")
          .attempts.flatMap((a) => a.calls).length,
        0,
      );
    for (const a of attempts)
      for (const c of a.calls)
        assert.equal(
          a.steps.filter((s) => s.calls.some((x) => x.id === c.id)).length,
          1,
          "request has one step owner",
        );
    assert(calls.some((c) => c.response.status === 200));
    assert(calls.some((c) => c.response.body));
    if (kind === "playwright-bdd") {
      assert.equal(
        data.features[0].name,
        "Real BDD API",
        "public feature suite title",
      );
      assert(
        data.scenarios.every(
          (s) =>
            s.file === "api.feature" && Number.isInteger(s.line) && s.line > 0,
        ),
        "public BDD feature source lines",
      );
      assert(
        attempts.some((a) =>
          a.steps.some(
            (s) => s.text.startsWith("Then the value") && s.keyword === "",
          ),
        ),
        "public BDD step titles retain one keyword",
      );
    }
    for (const secret of [
      "client-secret-value",
      "server-secret-value",
      "query-secret-value",
      "body-secret-value",
    ])
      assert(!html.includes(secret), "secret leaked: " + secret);
    if (kind === "playwright") {
      assert(
        !calls.some((c) => c.url.endsWith("/orphan")),
        "late request from a closed owner must not mix into a later test",
      );
      assert(
        data.scenarios
          .filter((s) => s.name === "next owner")
          .every((s) => s.attempts[0].calls.length === 3),
        "later test contains only its own API calls",
      );
      assert(
        data.scenarios
          .filter((s) => s.name === "next owner")
          .every((s) => s.attempts[0].assertions.length === 1),
        "late assertion does not mix with next test",
      );
      assert(
        data.scenarios
          .filter((s) => s.name === "shared BeforeAll context")
          .every((s) =>
            s.attempts[0].calls.some((c) => c.url.endsWith("/shared")),
          ),
        "shared context captured in live TestInfo scope",
      );
      assert(
        data.scenarios
          .filter((s) => s.name === "imported native fixture")
          .every((s) =>
            s.attempts[0].calls.some((c) => c.url.endsWith("/fixture")),
          ),
        "local derived fixture callback preserves scope",
      );
      assert(
        data.scenarios
          .filter((s) => s.name === "imported native fixture")
          .every((s) => s.attempts[0].assertions.length === 1),
        "imported fixture test assertions are captured in the same scope",
      );
      assert.equal(
        data.scenarios.find((s) => s.name === "expected failure").status,
        "PASSED",
      );
      assert.equal(
        data.scenarios.find((s) => s.name === "expected failure").attempts[0]
          .status,
        "FAILED",
      );
      assert.equal(
        data.scenarios.find((s) => s.name === "expected failure").attempts[0]
          .willRetry,
        false,
        "expected failure must not invent a retry",
      );
      assert.equal(
        data.scenarios.find((s) => s.name === "skipped test").attempts[0]
          .willRetry,
        false,
        "skipped test must not invent a retry",
      );
      assert.equal(
        data.scenarios.find((s) => s.name === "retry recovery").attempts[0]
          .willRetry,
        true,
        "observed retry is retained",
      );
      assert.equal(
        data.scenarios.find((s) => s.name === "retry recovery").attempts.length,
        2,
      );
      assert(calls.some((c) => c.response.status === 404));
      assert(calls.some((c) => c.error && c.response.status === null));
      const failure = assertions.find(
        (a) => !a.passed && a.expected === 999 && a.actual === 7,
      );
      assert(failure?.callId, "genuine failed assertion linked");
      assert(
        attempts.some((a) =>
          a.steps.some(
            (s) => s.text === "parallel API step" && s.calls.length === 2,
          ),
        ),
      );
    }
    if (process.env.VERIFY_SEQUENTIAL === "1") {
      await execute(native ? ["--workers=1"] : ["--parallel", "0"]);
      const sequential = model().data;
      assert.equal(sequential.summary.calls, calls.length);
      assert.deepEqual(
        sequential.scenarios
          .map((s) => [s.name, s.status, s.attempts.length])
          .sort(),
        data.scenarios.map((s) => [s.name, s.status, s.attempts.length]).sort(),
      );
    }
    if (kind === "cucumber") {
      for (const [i, selection] of profileSelections.entries()) {
        assert(
          (await execute(selection, 0)).includes("1 scenario"),
          "profile terminal summary",
        );
        assert.deepEqual(
          model()
            .data.scenarios.map((s) => s.name)
            .sort(),
          profileBaseline[i],
          "native selected-profile scenarios",
        );
      }
      await execute(["--tags", "@smoke"]);
      assert.equal(
        model().data.scenarios.length,
        1,
        "latest tag selection replaces report",
      );
      await execute();
      assert.equal(model().data.scenarios.length, 4);
    }
    assert.equal(
      fs.readdirSync(path.join(root, "reports")).length,
      2,
      "one owned HTML plus the original reporter's separate HTML",
    );
    reportPath();
    if (kind === "playwright" && process.env.VERIFY_SHARDS === "1") {
      for (const n of [1, 2]) {
        await node(
          bin("@playwright/test", "cli.js"),
          ["test", "--shard=" + n + "/2", "--reporter=blob"],
          [0, 1],
          { PLAYWRIGHT_BLOB_OUTPUT_DIR: path.join(root, "blob-" + n) },
        );
        for (const file of fs
          .readdirSync(path.join(root, "blob-" + n))
          .filter((f) => f.endsWith(".zip"))) {
          fs.mkdirSync(path.join(root, "merge-input"), { recursive: true });
          fs.copyFileSync(
            path.join(root, "blob-" + n, file),
            path.join(root, "merge-input", n + "-" + file),
          );
        }
      }
      write(
        "merge.config.cjs",
        `module.exports={reporter:[['${pkg}/playwright-reporter',{outputDirectory:'reports'}]]}`,
      );
      await node(
        bin("@playwright/test", "cli.js"),
        ["merge-reports", "--config=merge.config.cjs", "merge-input"],
        0,
      );
      const merged = model().data;
      assert(
        merged.run.started <=
          Math.min(
            ...merged.scenarios.flatMap((s) =>
              s.attempts.map((a) => a.started),
            ),
          ),
        "merge uses original native execution start",
      );
      assert.equal(
        merged.run.status,
        "FAILED",
        "merge preserves actual failed execution status",
      );
      assert.equal(merged.scenarios.length, data.scenarios.length);
      assert.equal(merged.summary.calls, calls.length);
      assert.equal(
        merged.scenarios.flatMap((s) => s.attempts.flatMap((a) => a.assertions))
          .length,
        assertions.length,
      );
      assert.deepEqual(
        merged.scenarios
          .map((s) => [s.name, s.status, s.attempts.length])
          .sort(),
        data.scenarios.map((s) => [s.name, s.status, s.attempts.length]).sort(),
      );
    }
    const summary = {
      status: "PASSED",
      platform: process.platform,
      node: process.version,
      framework: kind,
      playwright: pw,
      cucumber: kind === "cucumber" ? cuc : null,
      bdd: kind === "playwright-bdd" ? bdd : null,
      language: ts ? "TypeScript" : "JavaScript",
      module: esm ? "ESM" : "CommonJS",
      custom,
      projects: projects ? 2 : 1,
      scenarios: data.scenarios.length,
      attempts: attempts.length,
      calls: calls.length,
      assertions: assertions.length,
      existingHtmlReporterPreserved: "PASSED",
      report: reportPath(),
      consumer: root,
    };
    const managed =
      JSON.parse(state).entries.find(
        (e) => e.backup && e.file.startsWith(native ? "spec" : "support"),
      ) ?? JSON.parse(state).entries.find((e) => e.backup);
    const applied = fs.readFileSync(path.join(root, managed.file), "utf8");
    const backupFile = path.join(root, ".cucumber-api-report", managed.backup);
    const backupBytes = fs.readFileSync(backupFile);
    fs.appendFileSync(backupFile, "\n// corrupted backup\n");
    assert((await cli(["rollback", "--yes"], 1)).includes("Backup integrity"));
    assert.equal(
      fs.readFileSync(path.join(root, managed.file), "utf8"),
      applied,
    );
    fs.writeFileSync(backupFile, backupBytes);
    const escaped = JSON.parse(state);
    escaped.entries.find((e) => e.file === managed.file).backup =
      "../package.json";
    write(".cucumber-api-report/active.json", JSON.stringify(escaped));
    assert((await cli(["rollback", "--yes"], 1)).includes("Backup integrity"));
    write(".cucumber-api-report/active.json", state);
    write(managed.file, applied + "\n// consumer edit after setup\n");
    await cli(["rollback", "--yes"], 1);
    assert(
      fs
        .readFileSync(path.join(root, managed.file), "utf8")
        .endsWith("// consumer edit after setup\n"),
    );
    write(managed.file, applied);
    await cli(["rollback", "--yes"]);
    for (const [f, s] of Object.entries(original))
      if (!["package.json", "package-lock.json"].includes(f))
        assert.equal(
          fs.readFileSync(path.join(root, f), "utf8"),
          s,
          "rollback " + f,
        );
    await execute();
    write(
      "verification.json",
      JSON.stringify(
        {
          ...summary,
          setup: "PASSED",
          idempotence: "PASSED",
          rollback: "PASSED",
        },
        null,
        2,
      ),
    );
    console.log(JSON.stringify(summary, null, 2));
    if (process.env.VERIFY_ACCEPTANCE) {
      fs.mkdirSync(process.env.VERIFY_ACCEPTANCE, { recursive: true });
      fs.copyFileSync(
        reportPath(),
        path.join(process.env.VERIFY_ACCEPTANCE, "report.html"),
      );
    }
    if (process.env.VERIFY_RESULTS)
      fs.copyFileSync(
        path.join(root, "verification.json"),
        process.env.VERIFY_RESULTS,
      );
  } finally {
    await new Promise((r) => server.close(r));
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
