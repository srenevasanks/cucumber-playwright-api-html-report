/* Independent, baseline-first tarball consumers. No imports of repository runtime source. */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const forensicFixture = require("./forensics-fixture.cjs");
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
const callTuple = (c) => [
  new URL(c.url).searchParams.get("verificationId"),
  c.method,
  new URL(c.url).pathname,
];
const exported = (s) => (esm ? "export default " + s : "module.exports=" + s);
let interruptionChild,
  interruptReady = 0;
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
  if (env.HOOK_MODE === "interrupted" && args.includes("test")) {
    interruptionChild = child;
    interruptReady = 0;
  }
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
  const files = fs
    .readdirSync(path.join(root, "reports"))
    .filter((f) => f.endsWith(".html"));
  assert.equal(files.length, 1, "one current execution HTML");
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
  console.log("Hook consumer:", root, { kind, pw, cuc, bdd, ts, esm });
  const received = [];
  const server = http.createServer((req, res) => {
    const incoming = new URL(req.url, "http://localhost");
    const route = incoming.pathname,
      id = incoming.searchParams.get("verificationId");
    if (incoming.searchParams.get("redirectHop") !== "1")
      received.push([id, req.method, route]);
    res.setHeader("x-verification-id", id ?? "");
    if (forensicFixture.handle(req, res)) return;
    if (
      route === "/interrupt-ready/b" &&
      interruptionChild &&
      ++interruptReady === 2
    )
      setTimeout(() => interruptionChild.kill("SIGINT"), 100);
    if (route === "/xml") {
      res.setHeader("content-type", "application/xml");
      res.end("<root><value>7</value><token>hook-xml-secret</token></root>");
      return;
    }
    res.setHeader("content-type", "application/json");
    res.setHeader("set-cookie", "session=hook-server-secret");
    res.end(JSON.stringify({ value: 7, token: "hook-server-secret" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    write(
      "package.json",
      JSON.stringify({
        name: "independent-hooks",
        version: "1.0.0",
        private: true,
        dependencies: {
          "jsonpath-plus": "11.3.0",
          xpath: "0.1.0",
          "@xmldom/xmldom": "0.9.12",
        },
        type: esm ? "module" : "commonjs",
        ...(ts && kind === "cucumber"
          ? { scripts: { build: "tsc -p tsconfig.json" } }
          : {}),
        devDependencies:
          kind === "cucumber"
            ? { "@cucumber/cucumber": cuc, playwright: pw }
            : {
                "@playwright/test": pw,
                ...(kind === "playwright-bdd" ? { "playwright-bdd": bdd } : {}),
              },
      }),
    );
    const ext = extension;
    const client =
      imp(
        "{ request }",
        kind === "cucumber" ? "playwright" : "@playwright/test",
      ) +
      (kind !== "cucumber" ? imp("{ expect }", "@playwright/test") : "") +
      imp("{ strictEqual }", "node:assert") +
      imp("{appendFileSync}", "node:fs") +
      imp("{randomUUID}", "node:crypto") +
      imp("{ JSONPath }", "jsonpath-plus") +
      imp("{ select }", "xpath") +
      imp("{ DOMParser }", "@xmldom/xmldom") +
      `
function route(method${ts ? ":string" : ""},endpoint${ts ? ":string" : ""}){const id=randomUUID();appendFileSync('api-invocations.ndjson',JSON.stringify([id,method,endpoint])+'\\n');return ${JSON.stringify(base)}+endpoint+'?verificationId='+id}
const saved=new WeakMap${ts ? "<object,any>" : ""}();
async function exchange(label${ts ? ":string" : ""},world${ts ? "?:object" : ""}){const c=await request.newContext({extraHTTPHeaders:{authorization:'Bearer hook-client-secret'}});try{const results=await Promise.all([c.get(route('GET','/'+label+'/a')),c.post(route('POST','/'+label+'/b'),{data:{password:'hook-body-secret'}})]);for(const r of results){strictEqual(r.status(),200);const data=await r.json();strictEqual(data.value,7);if(world&&r===results[0])saved.set(world,data)}${kind !== "cucumber" ? "strictEqual('project-policy-value','project-policy-value');" : ""}if(process.env.HOOK_MODE?.startsWith('forensics')&&['global-setup','cucumber-before-all','before-each','bdd-before','cucumber-before'].includes(label))await hookFormats(c,label);return results[0]}finally{await c.dispose()}}
async function laterFailure(){const c=await request.newContext();try{const r=await c.get(route('GET',process.env.HOOK_MODE==='forensicsretry'?'/evidence/retry-value':'/later-failure'),{headers:{'x-scenario-key':process.env.FORENSIC_SCENARIO||'unknown'}});const body=await r.json();strictEqual(body.value,999)}finally{await c.dispose()}}
async function paths(){const c=await request.newContext();try{const r=await c.get(route('GET','/path-json'));const data=await r.json();strictEqual((JSONPath({path:'$.value',json:data})${ts ? " as unknown[]" : ""})[0],7);${kind !== "cucumber" ? "if(['soft','suitesoft','softskipfail','suitesoftskipfail'].includes(process.env.HOOK_MODE||'')){expect.soft(data.value).toBe(999);expect.soft(data.value).toBe(998);expect.soft(data.value).toBe(7)}" : ""}if(process.env.HOOK_MODE==='caught'){for(const expected of [999,998]){try{strictEqual(data.value,expected)}catch(error){strictEqual(Boolean(error),true)}}strictEqual(data.value,7)}const x=await c.get(route('GET','/xml'));const doc${ts ? ":any" : ""}=new DOMParser().parseFromString(await x.text(),'text/xml');strictEqual(select('string(/root/value)',doc),'7');strictEqual(select('string(/root/token)',doc),'hook-xml-secret');if(process.env.HOOK_MODE?.startsWith('forensics')){await formats();${kind !== "cucumber" ? "expect(7).toBeGreaterThan(0);try{expect(7).toBeGreaterThan(999)}catch(error){strictEqual(Boolean(error),true)}" : ""}}}finally{await c.dispose()}}
${forensicFixture.clientSource(ts)}
${esm || ts ? "export {exchange,paths,laterFailure,saved};" : "exports.exchange=exchange;exports.paths=paths;exports.laterFailure=laterFailure;exports.saved=saved;"}
`;
    write("clients/api." + ext, client);
    if (kind !== "cucumber") {
      write(
        "sentinel.cjs",
        String.raw`const fs=require('fs');module.exports=class{rows=[];onTestEnd(t,r){this.rows.push([t.title,r.status,r.retry]);const steps=[];function walk(list){for(const s of list){if(s.error||["expect","pw:api"].includes(s.category))steps.push({title:s.title,category:s.category,message:s.error?.message,location:s.location});walk(s.steps)}}walk(r.steps);fs.appendFileSync("native-events.ndjson",JSON.stringify({mode:process.env.HOOK_MODE,worker:r.workerIndex,errors:r.errors.map(e=>({message:e.message,location:e.location})),steps})+"\n")}onEnd(){fs.writeFileSync('native-results.json',JSON.stringify(this.rows.sort()))}}`,
      );
      for (const [file, phase] of [
        ["setup", "global-setup"],
        ["teardown", "global-teardown"],
      ])
        write(
          "support/" + file + "." + ext,
          imp("{ exchange,paths,laterFailure }", "../clients/api." + ext) +
            (esm || ts ? "export default " : "module.exports=") +
            `async function(){await exchange('${phase}');${file === "setup" ? "if(process.env.HOOK_MODE==='globaltimeout')await new Promise(()=>{});" : ""}${file === "setup" ? `if(process.env.HOOK_MODE==='globalfail')throw Error('global setup expected failure');return async()=>{await exchange('returned-teardown')}` : `if(process.env.HOOK_MODE==='teardownfail')throw Error('global teardown expected failure')`}}`,
        );
      const testImport =
        kind === "playwright-bdd" ? "playwright-bdd" : "@playwright/test";
      write(
        "support/fixtures." + ext,
        imp("{ test as base }", testImport) +
          imp("{ exchange,paths,laterFailure }", "../clients/api." + ext) +
          imp("{ strictEqual }", "node:assert") +
          `${esm || ts ? "export const test=" : "const test=exports.test="}base.extend${ts ? "<{local:string},{workerClient:string}>" : ""}({"workerClient":[async({},use)=>{await exchange('worker-setup');if(process.env.HOOK_MODE==='workerskip')base.skip();if(process.env.HOOK_MODE==='workerfail')strictEqual(7,999);if(process.env.HOOK_MODE==='workertimeout')await new Promise(()=>{});await use('worker');await exchange('worker-teardown')},{scope:'worker',auto:true,timeout:process.env.HOOK_MODE==='workertimeout'?500:30000}],async local({},use){await exchange('fixture-setup');if(process.env.HOOK_MODE==='fixtureskip')base.skip();await use('local');await exchange('fixture-teardown');if(process.env.HOOK_MODE==='fixtureafterskip')base.skip()}});`,
      );
      let config = `{metadata:{apiReport:{errorDetails:true,secretValues:['forensics-secret']}},projects:[{name:'hooks',metadata:{apiReport:{secretValues:['project-policy-value','forensics-secret'],maxBodyBytes:process.env.HOOK_MODE==='forensicscap'?512:undefined}}}],globalTimeout:process.env.HOOK_MODE==='globaltimeout'?3000:0,testDir:'spec',workers:2,fullyParallel:true,retries:2,globalSetup:'./support/setup.${ext}',globalTeardown:'./support/teardown.${ext}',reporter:[['./sentinel.cjs']]}`;
      if (kind === "playwright") {
        write(
          "spec/hooks.spec." + ext,
          imp("{ test }", "../support/fixtures." + ext) +
            imp("{ exchange,paths,laterFailure }", "../clients/api." + ext) +
            imp("{ strictEqual }", "node:assert") +
            `
test.beforeAll(async()=>{await exchange('before-all');if(process.env.HOOK_MODE==='suitefail')strictEqual(7,999);if(['suitesoft','suitesoftskipfail'].includes(process.env.HOOK_MODE||''))await paths();if(process.env.HOOK_MODE==='suitesoftskipfail')test.skip();if(process.env.HOOK_MODE==='suitefinallyfail'){try{test.skip()}finally{strictEqual(7,999)}}if(['suiteskip','suiteafterfail','suitehookskip'].includes(process.env.HOOK_MODE||''))test.skip();if(process.env.HOOK_MODE==='suitetimeout'){test.setTimeout(500);await new Promise(()=>{})}});
test.afterAll(async()=>{await exchange('after-all');if(process.env.HOOK_MODE==='suiteafterfail')strictEqual(7,999);if(process.env.HOOK_MODE==='suitehookskip')test.skip()});
test.beforeEach(async({},info)=>{process.env.FORENSIC_SCENARIO=info.title;await exchange('before-each');if(process.env.HOOK_MODE==='retry')strictEqual(info.retry,2);if(process.env.HOOK_MODE==='failed')strictEqual(7,999);if(['skipped','hookskips'].includes(process.env.HOOK_MODE||''))test.skip();if(process.env.HOOK_MODE==='skipfinallyfail'){try{test.skip()}finally{strictEqual(7,999)}}if(process.env.HOOK_MODE==='softskipfail'){await paths();test.skip()}if(process.env.HOOK_MODE==='timeout'){test.setTimeout(150);await new Promise(()=>{})}});
test.afterEach(async()=>{await exchange('after-each');if(process.env.HOOK_MODE==='afterfail')strictEqual(7,999);if(process.env.HOOK_MODE==='hookskips')test.skip()});
for(const name of ['first scenario','second scenario'])test(name,async({local})=>{strictEqual(local,'local');await test.step('first successful step',async()=>{await exchange('step-first');await paths();if(process.env.HOOK_MODE==='interrupted'){await exchange('interrupt-ready');await new Promise(()=>{})}});await test.step('later assertion-only step',async()=>{strictEqual(7,7);if(['latefail','forensicsretry'].includes(process.env.HOOK_MODE||'')){await laterFailure()}})});
`,
        );
      } else {
        config = config.replace(
          "'spec'",
          `defineBddConfig({features:'features/*.feature',steps:['support/steps.${ext}'],importTestFrom:'support/fixtures.${ext}'})`,
        );
        write(
          "features/first.feature",
          "@smoke\nFeature: First hooks\n Scenario Outline: first <label>\n  Given a real API exchange\n  Then an assertion-only step\n Examples:\n  | label |\n  | one |\n  | two |\n",
        );
        write(
          "features/second.feature",
          "@regression\nFeature: Second hooks\n Scenario: another scenario\n  Given a real API exchange\n  Then an assertion-only step\n",
        );
        write(
          "support/steps." + ext,
          imp("{ createBdd }", "playwright-bdd") +
            imp("{ test }", "./fixtures." + ext) +
            imp("{ exchange,paths,laterFailure }", "../clients/api." + ext) +
            imp("{ strictEqual }", "node:assert") +
            `
const {Given,Then,Before,After,BeforeAll,AfterAll,BeforeStep:setupStep,AfterStep${!bdd.startsWith("8.") ? ",BeforeWorker:setupWorker,AfterWorker:cleanupWorker" : ""}}=createBdd(test);
${!bdd.startsWith("8.") ? "setupWorker({timeout:process.env.HOOK_MODE==='bddworkertimeout'?500:30000},async({})=>{await exchange('bdd-worker-before');if(process.env.HOOK_MODE==='bddworkerfail')strictEqual(7,999);if(process.env.HOOK_MODE==='bddworkerskip')test.skip();if(process.env.HOOK_MODE==='bddworkertimeout')await new Promise(()=>{})});cleanupWorker(async({})=>{await exchange('bdd-worker-after')});" : ""}
setupStep({timeout:process.env.HOOK_MODE==='steptimeout'?150:5000},async({})=>{await exchange('bdd-before-step');if(process.env.HOOK_MODE==='stepfail')strictEqual(7,999);if(process.env.HOOK_MODE==='stepskip')test.skip();if(process.env.HOOK_MODE==='steptimeout')await new Promise(()=>{})});AfterStep({name:'Verification after-step'},async({})=>{await exchange('bdd-after-step');if(process.env.HOOK_MODE==='stepafterfail')strictEqual(7,999)});
BeforeAll(async({})=>{await exchange('bdd-before-all');if(process.env.HOOK_MODE==='suitefail')strictEqual(7,999)});AfterAll(async({})=>{await exchange('bdd-after-all')});
Before(async({$testInfo})=>{process.env.FORENSIC_SCENARIO=$testInfo.title;await exchange('bdd-before');if(process.env.HOOK_MODE==='retry')strictEqual($testInfo.retry,2);if(process.env.HOOK_MODE==='failed')strictEqual(7,999);if(process.env.HOOK_MODE==='skipped')test.skip();if(process.env.HOOK_MODE==='skipfinallyfail'){try{test.skip()}finally{strictEqual(7,999)}}if(process.env.HOOK_MODE==='softskipfail'){await paths();test.skip()}if(process.env.HOOK_MODE==='timeout'){$testInfo.setTimeout(150);await new Promise(()=>{})}});
After(async({})=>{await exchange('bdd-after');if(process.env.HOOK_MODE==='afterfail')strictEqual(7,999)});Given('a real API exchange',async({local})=>{strictEqual(local,'local');await exchange('bdd-step');await paths()});Then('an assertion-only step',async({})=>{strictEqual(7,7);if(['latefail','forensicsretry'].includes(process.env.HOOK_MODE||'')){await laterFailure()}});
`,
        );
      }
      write(
        "playwright.config." + (esm ? "mjs" : "cjs"),
        (kind === "playwright-bdd"
          ? imp("{ defineBddConfig }", "playwright-bdd")
          : "") + exported(config),
      );
    } else {
      write(
        "features/first.feature",
        "@smoke\nFeature: First hooks\n Scenario Outline: first <label>\n  Given a real API exchange\n  Then an assertion-only step\n Examples:\n  | label |\n  | one |\n  | two |\n",
      );
      write(
        "features/second.feature",
        "@regression\nFeature: Second hooks\n Scenario: another scenario\n  Given a real API exchange\n  Then an assertion-only step\n",
      );
      write(
        "support/steps." + ext,
        imp(
          `{ BeforeAll,AfterAll,Before,After,Given,Then,BeforeStep,AfterStep,setWorldConstructor,setDefinitionFunctionWrapper${cuc.startsWith("13.") ? ",HookTarget" : ""} }`,
          "@cucumber/cucumber",
        ) +
          imp("{ strictEqual }", "node:assert") +
          imp(
            "{ exchange,paths,laterFailure,saved }",
            "../clients/api." + ext,
          ) +
          `
setWorldConstructor(function(options${ts ? ":any" : ""}){return Object.freeze({attach:options.attach,log:options.log,link:options.link,parameters:options.parameters})});
setDefinitionFunctionWrapper(function(fn${ts ? ":Function" : ""}){const wrapped=function(${ts ? "this:unknown," : ""}...args${ts ? ":any[]" : ""}){return Reflect.apply(fn,this,args)};Object.defineProperty(wrapped,'length',{value:fn.length});return wrapped});
${cuc.startsWith("13.") ? `BeforeAll({name:'Coordinator setup',on:HookTarget.COORDINATOR},async function(){await exchange('coordinator-setup')});\nAfterAll({name:'Coordinator teardown',on:HookTarget.COORDINATOR},async function(){await exchange('coordinator-teardown')});` : ""}
BeforeAll({name:'Synchronous verification'},function(){strictEqual(7,7)});
BeforeAll({name:'Callback verification'},function(done${ts ? "?:(error?:unknown)=>void" : ""}){exchange('callback-before-all').then(()=>done?.(),done)});
BeforeAll({timeout:process.env.HOOK_MODE==='globaltimeout'?500:5000},async function(){await exchange('cucumber-before-all');if(process.env.HOOK_MODE==='globaltimeout')await new Promise(()=>{});if(process.env.HOOK_MODE==='globalfail')throw Error('global setup expected failure')});
AfterAll(async function(){await exchange('cucumber-after-all');if(process.env.HOOK_MODE==='teardownfail')throw Error('global teardown expected failure')});
const tries=new Map${ts ? "<string,number>" : ""}();
Before({timeout:process.env.HOOK_MODE==='timeout'?500:5000},async function({pickle}){process.env.FORENSIC_SCENARIO=pickle.id;await exchange('cucumber-before');if(process.env.HOOK_MODE==='retry'){const n=tries.get(pickle.id)??0;tries.set(pickle.id,n+1);strictEqual(n,2)}if(process.env.HOOK_MODE==='failed')strictEqual(7,999);if(process.env.HOOK_MODE==='skipped')return 'skipped';if(process.env.HOOK_MODE==='timeout')await new Promise(()=>{})});
BeforeStep(async function(){await exchange('cucumber-before-step',this)});AfterStep(async function(){await exchange('cucumber-after-step');const cached=saved.get(this);strictEqual(cached.value,7)});After(async function(){await exchange('cucumber-after');if(process.env.HOOK_MODE==='afterfail')strictEqual(7,999)});Given('a real API exchange',async function(){const cached=saved.get(this);strictEqual(cached.value,7);const alias=cached.token;strictEqual(alias,'hook-server-secret');await exchange('cucumber-step');await paths()});if(process.env.HOOK_MODE!=='undefined')Then('an assertion-only step',async function(){if(process.env.HOOK_MODE==='pending')return 'pending';strictEqual(7,7);if(['latefail','forensicsretry'].includes(process.env.HOOK_MODE||'')){await laterFailure()}});
`,
      );
      const configuration = {
        smoke: { tags: "@smoke" },
        regression: { tags: "@regression" },
        default: {
          paths: ["features/*.feature"],
          [esm ? "import" : "require"]: [
            `${ts ? "built/" : ""}support/*.${ts ? (esm ? "mjs" : "js") : ext}`,
          ],
          format: ["summary", "json:native-results.json"],
          parallel: 2,
          retry: 2,
          formatOptions: {
            apiReport: {
              errorDetails: true,
              secretValues: ["forensics-secret"],
              maxBodyBytes: Number(process.env.VERIFY_BODY_LIMIT) || 8388608,
            },
          },
        },
      };
      const configFormat = process.env.VERIFY_CONFIG;
      write(
        "cucumber." + (configFormat || (esm ? "mjs" : "cjs")),
        configFormat === "json"
          ? JSON.stringify(configuration, null, 2)
          : configFormat === "yaml"
            ? Object.entries(configuration)
                .map(([key, value]) => key + ": " + JSON.stringify(value))
                .join("\n")
            : esm
              ? "export default async()=> (" +
                JSON.stringify(configuration) +
                ");"
              : exported(JSON.stringify(configuration)),
      );
    }
    await run("npm", ["install", "--no-audit", "--no-fund"]);
    if (ts) {
      await run("npm", [
        "install",
        "--save-dev",
        "typescript@6.0.3",
        "@types/node@24.10.1",
      ]);
      write(
        "tsconfig.json",
        JSON.stringify({
          compilerOptions: {
            target: "ES2022",
            module: "NodeNext",
            moduleResolution: "NodeNext",
            skipLibCheck: true,
            strict: true,
            types: ["node"],
            noEmit: kind !== "cucumber",
            ...(kind === "cucumber"
              ? {
                  rootDir: ".",
                  outDir: "built",
                  rewriteRelativeImportExtensions: true,
                }
              : {}),
            allowImportingTsExtensions: true,
          },
          include: ["support/*", "clients/*", "spec/*"],
        }),
      );
    }
    let reporterInstalled = false;
    const execute = async (mode, extra = []) => {
      forensicFixture.reset();
      if (fs.existsSync(path.join(root, "api-timings.ndjson")))
        fs.unlinkSync(path.join(root, "api-timings.ndjson"));
      if (ts) await node(bin("typescript", "bin/tsc"), ["-p", "tsconfig.json"]);
      if (fs.existsSync(path.join(root, "native-results.json")))
        fs.unlinkSync(path.join(root, "native-results.json"));
      if (fs.existsSync(path.join(root, "api-invocations.ndjson")))
        fs.unlinkSync(path.join(root, "api-invocations.ndjson"));
      const env = { HOOK_MODE: mode };
      if (kind === "playwright-bdd")
        await node(
          bin("playwright-bdd", "dist/cli/index.js"),
          ["test"],
          0,
          env,
        );
      const output =
        kind === "cucumber"
          ? await node(
              bin("@cucumber/cucumber", "bin/cucumber.js"),
              extra,
              mode === "interrupted"
                ? 130
                : [
                      "normal",
                      "forensics",
                      "forensicsretry",
                      "forensicscap",
                      "caught",
                      "retry",
                      "skipped",
                      "stepskip",
                      "suiteskip",
                    ].includes(mode)
                  ? 0
                  : 1,
              env,
            )
          : await node(
              bin("@playwright/test", "cli.js"),
              ["test"],
              mode === "interrupted"
                ? 130
                : [
                      "normal",
                      "forensics",
                      "forensicsretry",
                      "forensicscap",
                      "caught",
                      "retry",
                      "skipped",
                      "stepskip",
                      "suiteskip",
                      "suiteafterfail",
                      "skipfinallyfail",
                      "suitefinallyfail",
                      "softskipfail",
                      "suitesoftskipfail",
                      "workerskip",
                      "fixtureskip",
                      "fixtureafterskip",
                      "bddworkerskip",
                      "suitehookskip",
                      "hookskips",
                    ].includes(mode)
                  ? 0
                  : 1,
              env,
            );
      const rows = fs.existsSync(path.join(root, "native-results.json"))
        ? JSON.parse(
            fs.readFileSync(path.join(root, "native-results.json"), "utf8"),
          )
        : [];
      return {
        invocations: fs.existsSync(path.join(root, "api-invocations.ndjson"))
          ? fs
              .readFileSync(path.join(root, "api-invocations.ndjson"), "utf8")
              .trim()
              .split("\n")
              .filter(Boolean)
              .map((line) => JSON.parse(line))
          : [],
        rows:
          kind === "cucumber"
            ? rows
                .flatMap((f) =>
                  f.elements.map((s) => {
                    const steps = [...s.steps];
                    if (reporterInstalled) {
                      const first = steps.findIndex(
                        (st) => st.hidden && st.keyword === "Before",
                      );
                      const last = steps.findLastIndex(
                        (st) => st.hidden && st.keyword === "After",
                      );
                      assert(
                        first >= 0 && last > first,
                        "automatic lifecycle hooks have expected positions",
                      );
                      assert.equal(
                        steps[first].result.status,
                        "passed",
                        "automatic initialization",
                      );
                      assert.equal(
                        steps[last].result.status,
                        "passed",
                        "automatic finalization",
                      );
                      steps.splice(last, 1);
                      steps.splice(first, 1);
                    }
                    return [
                      s.name,
                      steps.map((st) => [
                        st.keyword,
                        st.name ?? "",
                        st.result.status,
                      ]),
                    ];
                  }),
                )
                .sort()
            : rows,
        output,
      };
    };
    const modes = process.env.HOOK_MODES?.split(",") ?? [
      "normal",
      "forensics",
      "forensicsretry",
      ...(kind !== "cucumber" ? ["forensicscap"] : []),
      "caught",
      "failed",
      "latefail",
      "retry",
      "skipped",
      "timeout",
      "globalfail",
      "globaltimeout",
      "teardownfail",
      "afterfail",
      ...(kind !== "cucumber"
        ? [
            "soft",
            "workerfail",
            "workertimeout",
            "suitefail",
            "workerskip",
            "fixtureskip",
            "fixtureafterskip",
            "skipfinallyfail",
            "softskipfail",
            ...(kind === "playwright"
              ? [
                  "suiteskip",
                  "suiteafterfail",
                  "suitefinallyfail",
                  "suitesoftskipfail",
                  "suitehookskip",
                  "hookskips",
                  "suitesoft",
                  "suitetimeout",
                  ...(process.platform !== "win32" ? ["interrupted"] : []),
                ]
              : []),
          ]
        : ["pending", "undefined"]),
      ...(kind === "playwright-bdd"
        ? [
            "stepfail",
            "steptimeout",
            "stepskip",
            "stepafterfail",
            ...(!bdd.startsWith("8.")
              ? ["bddworkerfail", "bddworkerskip", "bddworkertimeout"]
              : []),
          ]
        : []),
    ];
    const baseline = {};
    const selections = {};
    if (kind === "cucumber")
      for (const tag of ["smoke", "regression"])
        selections[tag] = (
          await execute("normal", ["-p", "default", "-p", tag])
        ).rows;
    if (!modes.includes("normal")) await execute("normal");
    for (const mode of modes) baseline[mode] = (await execute(mode)).rows;
    const original = snapshot(
      fs
        .readdirSync(root, { recursive: true })
        .filter(
          (f) =>
            !f.startsWith("node_modules") &&
            !f.startsWith("built") &&
            (/\.(?:cjs|mjs|ts|mts|feature)$/.test(f) ||
              /^cucumber\.(?:json|ya?ml)$/.test(f)) &&
            !f.includes(".features-gen"),
        ),
    );
    await run("npm", ["install", "--no-audit", "--no-fund", tar]);
    const dry = await cli(["setup", "--framework", kind, "--dry-run"]);
    assert(dry.includes("Proposed automatic integration"));
    assert(!fs.existsSync(path.join(root, ".cucumber-api-report/active.json")));
    await cli(["setup", "--framework", kind, "--yes"]);
    reporterInstalled = true;
    const applied = fs.readFileSync(
      path.join(root, ".cucumber-api-report/active.json"),
      "utf8",
    );
    await cli(["setup", "--framework", kind, "--yes"]);
    assert.equal(
      fs.readFileSync(
        path.join(root, ".cucumber-api-report/active.json"),
        "utf8",
      ),
      applied,
    );
    const results = [];
    for (const mode of modes) {
      const receivedStart = received.length;
      const runResult = await execute(mode);
      assert.deepEqual(
        runResult.rows,
        baseline[mode],
        mode + " native outcomes",
      );
      const { data, html } = model();
      assert(
        !data.scenarios.some((s) =>
          s.attempts.some((a) =>
            a.steps.some((st) => st.text.includes("_apiReportEvidence")),
          ),
        ),
        "reporter implementation fixtures are not presented as user hooks",
      );
      if (process.env.HOOK_ACCEPTANCE) {
        fs.mkdirSync(process.env.HOOK_ACCEPTANCE, { recursive: true });
        fs.writeFileSync(
          path.join(process.env.HOOK_ACCEPTANCE, "report.html"),
          html,
        );
      }
      const global = data.runHooks.flatMap((h) => h.calls),
        scoped = data.scenarios.flatMap((s) =>
          s.attempts.flatMap((a) => a.calls),
        );
      assert(global.length > 0, mode + " genuine run/worker evidence");
      assert.equal(data.summary.calls, global.length + scoped.length);
      const traffic = [...global, ...scoped];
      for (const c of traffic.filter(
        (c) => c.error || c.response.status === null,
      ))
        console.error(
          "Incomplete API evidence:",
          JSON.stringify({
            mode,
            url: new URL(c.url).pathname,
            phase: c.phase,
            status: c.response.status,
            error: c.error,
            hook: data.runHooks.find((h) => h.calls.some((v) => v.id === c.id))
              ?.status,
          }),
        );
      // Client invocations are an independent oracle: cancellation may prevent
      // delivery, so wire traffic alone cannot establish the attempted call count.
      assert.deepEqual(
        traffic.map(callTuple).sort(),
        runResult.invocations.sort(),
        mode +
          " every independently logged client invocation captured exactly once",
      );
      assert.equal(
        new Set(traffic.map((c) => callTuple(c)[0])).size,
        traffic.length,
        "unique invocation IDs forbid duplicated or borrowed evidence",
      );
      const delivered = received.slice(receivedStart),
        deliveredIds = new Set(delivered.map((r) => r[0]));
      assert.equal(
        deliveredIds.size,
        delivered.length,
        "server sees each invocation at most once",
      );
      for (const row of delivered)
        assert(
          traffic.some(
            (c) => JSON.stringify(callTuple(c)) === JSON.stringify(row),
          ),
          "every received request has its original invocation evidence",
        );
      for (const c of traffic)
        if (!deliveredIds.has(callTuple(c)[0])) {
          assert(
            ["globaltimeout", "interrupted"].includes(mode),
            "only deliberate cancellation permits an invocation not reaching the server",
          );
          assert.equal(
            c.response.status,
            null,
            "never invent an HTTP response for an undelivered invocation",
          );
          assert(
            c.phase === "started" || c.error,
            "undelivered invocation retains incomplete/transport evidence",
          );
          assert(
            ![
              ...data.runHooks.flatMap((h) => h.assertions),
              ...data.scenarios.flatMap((s) =>
                s.attempts.flatMap((a) => a.assertions),
              ),
            ].some((a) => a.callId === c.id),
            "no response assertion invented for an undelivered invocation",
          );
        }
      for (const c of traffic) {
        if (
          ["interrupted", "globaltimeout"].includes(mode) &&
          c.response.status === null
        )
          continue;
        if (new URL(c.url).pathname.startsWith("/evidence/")) {
          forensicFixture.verifyCall(c, { limited: mode === "forensicscap" });
          continue;
        }
        assert.equal(c.response.status, 200);
        assert.equal(
          c.response.headers["x-verification-id"],
          callTuple(c)[0],
          "response belongs to this exact independent invocation",
        );
        if (new URL(c.url).pathname !== "/xml")
          assert.equal(c.response.body.value.value, 7, "genuine response body");
      }
      assert(
        !scoped.some((c) =>
          /\/(?:global-|worker-|returned-teardown|before-all|after-all|bdd-worker-|bdd-before-all|bdd-after-all|cucumber-before-all|cucumber-after-all)/.test(
            new URL(c.url).pathname,
          ),
        ),
        "global requests never assigned to a scenario",
      );
      for (const h of data.runHooks)
        for (const a of h.assertions)
          if (a.callId)
            assert(
              h.calls.some((c) => c.id === a.callId),
              "hook assertion owns real response",
            );
      if (kind === "playwright-bdd")
        for (const a of data.scenarios.flatMap((s) => s.attempts)) {
          for (const call of a.calls) {
            const phase = [
              ["/bdd-before/", "BDD_BEFORE"],
              ["/bdd-after/", "BDD_AFTER"],
              ["/bdd-before-step/", "BDD_BEFORE_STEP"],
              ["/bdd-after-step/", "BDD_AFTER_STEP"],
            ].find(([prefix]) =>
              new URL(call.url).pathname.startsWith(prefix),
            )?.[1];
            if (!phase) continue;
            const owner = a.steps.find((st) =>
              st.calls.some((c) => c.id === call.id),
            );
            assert(
              owner && owner.kind === "hook" && owner.phase === phase,
              "every BDD hook request belongs to its actual hook, not the Gherkin body",
            );
          }
          if (mode === "normal")
            for (const [phase, count] of [
              ["BDD_BEFORE", 1],
              ["BDD_AFTER", 1],
              ["BDD_BEFORE_STEP", 2],
              ["BDD_AFTER_STEP", 2],
            ])
              assert.equal(
                a.steps.filter(
                  (st) =>
                    st.phase === phase &&
                    st.calls.length === 2 &&
                    st.assertions.length >= 4,
                ).length,
                count,
                "separate genuine BDD hook executions and assertions",
              );
        }
      if (
        kind !== "cucumber" &&
        ["skipped", "stepskip", "hookskips"].includes(mode)
      )
        for (const a of data.scenarios.flatMap((s) => s.attempts)) {
          const phase =
            kind === "playwright"
              ? "BEFORE_EACH"
              : mode === "stepskip"
                ? "BDD_BEFORE_STEP"
                : "BDD_BEFORE";
          assert(
            a.steps.some((st) => st.phase === phase && st.status === "SKIPPED"),
            "public expectedStatus transition identifies the actual skipped hook",
          );
          assert(
            !a.steps.some((st) => st.status === "FAILED"),
            "native skip propagation is not presented as a hook failure",
          );
          if (mode === "hookskips")
            assert(
              a.steps.some(
                (st) => st.phase === "AFTER_EACH" && st.status === "SKIPPED",
              ),
              "a second real skip remains a skip when expectedStatus was already skipped",
            );
        }
      if (kind === "playwright-bdd" && mode === "steptimeout")
        for (const a of data.scenarios.flatMap((s) => s.attempts)) {
          assert(
            a.steps.some(
              (st) =>
                st.phase === "BDD_BEFORE_STEP" &&
                st.status === "UNKNOWN" &&
                st.duration === null,
            ),
            "a callback left unfinished by the SDK timeout is never claimed passed",
          );
          assert(
            a.steps.some((st) => st.kind === "step" && st.status === "FAILED"),
            "the public owning Gherkin step retains its real timeout failure",
          );
        }
      if (
        kind === "playwright-bdd" &&
        ["stepfail", "stepafterfail"].includes(mode)
      )
        for (const a of data.scenarios.flatMap((s) => s.attempts))
          assert(
            a.steps.some(
              (st) =>
                st.phase ===
                  (mode === "stepfail"
                    ? "BDD_BEFORE_STEP"
                    : "BDD_AFTER_STEP") &&
                st.status === "FAILED" &&
                st.assertions.some(
                  (v) => !v.passed && v.expected === 999 && v.actual === 7,
                ),
            ),
            "real failed equality and native failure belong to the same hook",
          );
      if (mode === "normal") {
        if (kind === "cucumber")
          for (const a of data.scenarios.flatMap((s) => s.attempts)) {
            for (const phase of ["CUCUMBER_BEFORE_STEP", "CUCUMBER_AFTER_STEP"])
              assert.equal(
                a.steps.filter((h) => h.phase === phase && h.calls.length === 2)
                  .length,
                2,
                "each actual Cucumber step hook has its own evidence",
              );
            assert(
              a.assertions.some(
                (x) =>
                  x.callId &&
                  a.steps.some(
                    (h) =>
                      h.phase === "CUCUMBER_BEFORE_STEP" &&
                      h.calls.some((c) => c.id === x.callId),
                  ) &&
                  a.steps.some(
                    (st) =>
                      st.kind === "step" &&
                      st.assertions.some((v) => v.id === x.id),
                  ),
              ),
              "later step assertion links to its real hook response",
            );
          }
        if (kind === "cucumber")
          assert(
            data.runHooks.every((h) =>
              h.scopeName === "Synchronous verification"
                ? h.calls.length === 0 &&
                  h.assertions.length === 1 &&
                  h.status === "PASSED"
                : h.calls.length === 2,
            ),
            "each native global hook and journal have one correlated row",
          );
        assert(scoped.length > 0);
        assert(
          data.runHooks.some(
            (h) => h.assertions.length >= 4 && h.calls.length >= 2,
          ),
        );
        assert(data.scenarios.length >= 2);
        const evidence = data.scenarios.flatMap((s) =>
          s.attempts.flatMap((a) => a.assertions),
        );
        const callFor = (a) => traffic.find((c) => c.id === a.callId);
        assert(
          evidence.some(
            (a) =>
              a.subject === "$.value" &&
              a.passed &&
              a.expected === 7 &&
              a.actual === 7 &&
              callFor(a) &&
              new URL(callFor(a).url).pathname === "/path-json",
          ),
          "genuine JSONPath assertion linked to its JSON response",
        );
        assert(
          evidence.some(
            (a) =>
              a.subject === "XPath:string(/root/value)" &&
              a.passed &&
              a.expected === "7" &&
              a.actual === "7" &&
              callFor(a) &&
              new URL(callFor(a).url).pathname === "/xml",
          ),
          "genuine XPath assertion linked to its XML response",
        );
        assert(
          evidence.some(
            (a) =>
              a.subject === "XPath:string(/root/token)" &&
              a.expected === "[REDACTED]" &&
              a.actual === "[REDACTED]",
          ),
          "XPath credentials redacted in assertion operands",
        );
        if (kind !== "cucumber")
          assert(
            global.some((c) => c.url.includes("/global-teardown/")),
            "actual global teardown captured",
          );
      }
      if (mode === "caught") {
        assert.equal(data.run.status, "PASSED");
        for (const s of data.scenarios) {
          assert.equal(s.status, "PASSED");
          assert.equal(
            s.attempts[0].assertions.filter(
              (a) =>
                !a.passed && [999, 998].includes(a.expected) && a.actual === 7,
            ).length,
            2,
            "caught assertion failures retained without changing native outcome",
          );
        }
      }
      if (mode === "failed")
        assert(
          data.scenarios.some((s) =>
            s.attempts.some((a) =>
              a.assertions.some(
                (x) => !x.passed && x.expected === 999 && x.actual === 7,
              ),
            ),
          ),
        );
      if (mode === "retry")
        assert(
          data.scenarios.every(
            (s) => s.status === "PASSED" && s.attempts.length === 3,
          ),
          "two failed attempts followed by genuine successful third attempt",
        );
      if (mode === "workertimeout" || mode === "workerfail") {
        const hooks = data.runHooks.filter((h) => h.phase === "WORKER_FIXTURE");
        assert(hooks.length > 0);
        assert(
          hooks.every((h) => h.status === "FAILED" && h.calls.length === 2),
          "public worker fixture failure preserves genuine evidence",
        );
      }
      if (mode === "workerskip") {
        const hooks = data.runHooks.filter((h) => h.phase === "WORKER_FIXTURE");
        assert(hooks.length > 0);
        assert(
          hooks.every(
            (h) => h.status === "SKIPPED" && !h.error && h.calls.length === 2,
          ),
          "worker fixture skip keeps actual setup evidence without a false failure",
        );
      }
      if (["workerskip", "fixtureskip", "fixtureafterskip"].includes(mode)) {
        assert(
          data.scenarios.some((s) => s.status === "SKIPPED"),
          "actual native skipped scenarios preserved alongside unaffected scenarios",
        );
        for (const attempt of data.scenarios
          .flatMap((s) => s.attempts)
          .filter((a) => a.status === "SKIPPED")) {
          const hooks = attempt.steps.filter((st) => st.kind === "hook");
          assert(
            !hooks.some((st) => st.status === "FAILED"),
            "fixture skip control is not a hook failure",
          );
          assert(
            hooks.some(
              (st) =>
                st.phase === "PLAYWRIGHT_FIXTURE" && st.status === "SKIPPED",
            ),
            "actual fixture skip span is visible",
          );
        }
      }
      if (
        ["bddworkerfail", "bddworkerskip", "bddworkertimeout"].includes(mode)
      ) {
        if (mode === "bddworkerskip")
          for (const attempt of data.scenarios
            .flatMap((s) => s.attempts)
            .filter((a) => a.status === "SKIPPED"))
            assert(
              !attempt.steps.some(
                (st) => st.kind === "hook" && st.status === "FAILED",
              ),
              "native BDD skip containers are skipped, not failed",
            );
        const hooks = data.runHooks.filter(
          (h) =>
            h.phase === "BDD_WORKER_HOOK" &&
            h.calls.some((c) =>
              new URL(c.url).pathname.startsWith("/bdd-worker-before/"),
            ),
        );
        assert(hooks.length, "actual BDD BeforeWorker callback captured");
        for (const hook of hooks) {
          assert.equal(hook.calls.length, 2);
          if (mode === "bddworkerfail") {
            assert.equal(hook.status, "FAILED");
            assert(
              hook.assertions.some(
                (a) => !a.passed && a.expected === 999 && a.actual === 7,
              ),
            );
          } else if (mode === "bddworkerskip") {
            assert.equal(hook.status, "SKIPPED");
            assert.equal(hook.error, undefined);
          } else
            assert(
              ["FAILED", "UNKNOWN"].includes(hook.status),
              "an aborted worker callback never claims successful completion",
            );
        }
      }
      if (mode === "soft")
        for (const s of data.scenarios)
          for (const a of s.attempts) {
            const soft = a.assertions.filter((x) =>
              [999, 998].includes(x.expected),
            );
            assert.equal(soft.length, 2, "both real soft failures captured");
            assert(
              soft.every((x) => !x.passed && x.actual === 7),
              "soft outcomes come from public error counter",
            );
          }
      if (mode === "suiteafterfail") {
        assert.equal(
          data.run.status,
          "PASSED",
          "native final skip/retry outcome is preserved",
        );
        const before = data.runHooks.filter((h) => h.phase === "BEFORE_ALL");
        const after = data.runHooks.filter((h) => h.phase === "AFTER_ALL");
        assert(
          before.length && after.length,
          "both actual suite lifecycle scopes retained",
        );
        assert(
          before.every((h) => h.status === "SKIPPED" && !h.error),
          "suite skip remains a skip",
        );
        for (const attempt of data.scenarios.flatMap((s) => s.attempts)) {
          assert(
            attempt.steps
              .filter((st) => st.text === "beforeAll hook")
              .every((st) => st.status === "SKIPPED" && !st.error),
            "the exact native skip span retains its own outcome",
          );
          assert(
            !attempt.steps.some(
              (st) =>
                st.phase === "TEST_BODY" &&
                st.error &&
                !st.calls.length &&
                !st.assertions.length,
            ),
            "an attempt-level cleanup error is not presented as an executed body",
          );
        }
        assert(
          after.every(
            (h) =>
              h.status === "FAILED" &&
              h.assertions.some(
                (a) => !a.passed && a.expected === 999 && a.actual === 7,
              ),
          ),
          "cleanup failure cannot be classified from the earlier skipped test outcome",
        );
      }
      if (mode === "suitehookskip") {
        const hooks = data.runHooks.filter((h) =>
          ["BEFORE_ALL", "AFTER_ALL"].includes(h.phase),
        );
        assert(
          hooks.some((h) => h.phase === "BEFORE_ALL") &&
            hooks.some((h) => h.phase === "AFTER_ALL"),
        );
        assert(
          hooks.every((h) => h.status === "SKIPPED" && !h.error),
          "both actual suite skip controls remain skipped",
        );
      }
      if (
        [
          "skipfinallyfail",
          "suitefinallyfail",
          "softskipfail",
          "suitesoftskipfail",
        ].includes(mode)
      ) {
        const hooks = ["suitefinallyfail", "suitesoftskipfail"].includes(mode)
          ? data.runHooks.filter((h) => h.phase === "BEFORE_ALL")
          : data.scenarios
              .flatMap((s) => s.attempts.flatMap((a) => a.steps))
              .filter((st) => ["BEFORE_EACH", "BDD_BEFORE"].includes(st.phase));
        assert(hooks.length > 0);
        assert(
          hooks.every((h) => h.status === "FAILED" && h.error),
          "a real finally assertion failure cannot be hidden by an earlier skip request",
        );
        assert(
          hooks.every((h) =>
            h.assertions.some(
              (a) => !a.passed && a.actual === 7 && a.expected === 999,
            ),
          ),
          "genuine finally failure evidence is retained in the hook",
        );
        if (["softskipfail", "suitesoftskipfail"].includes(mode))
          for (const hook of hooks) {
            const failures = hook.assertions.filter(
              (a) => !a.passed && [999, 998].includes(a.expected),
            );
            assert.equal(failures.length, 2);
            assert(
              failures.every(
                (a) =>
                  a.actual === 7 &&
                  hook.calls.some(
                    (c) =>
                      c.id === a.callId &&
                      new URL(c.url).pathname === "/path-json",
                  ),
              ),
              "real soft failures stay linked to the exact response before the skip",
            );
          }
      }
      if (mode === "suitesoft") {
        const hooks = data.runHooks.filter((h) => h.phase === "BEFORE_ALL");
        assert(hooks.length);
        for (const hook of hooks) {
          const failures = hook.assertions.filter(
            (a) => !a.passed && [999, 998].includes(a.expected),
          );
          assert.equal(failures.length, 2);
          assert(
            failures.every(
              (a) =>
                a.actual === 7 &&
                hook.calls.some(
                  (c) =>
                    c.id === a.callId &&
                    new URL(c.url).pathname === "/path-json",
                ),
            ),
            "both global soft failures link to their genuine response",
          );
        }
        const native = fs
          .readFileSync(path.join(root, "native-events.ndjson"), "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map(JSON.parse)
          .filter((e) => e.mode === mode);
        if (
          native.some((e) =>
            e.steps.some(
              (st) => st.category === "hook" && st.title === "beforeAll hook",
            ),
          )
        )
          assert(
            hooks.every((h) => h.status === "FAILED"),
            "public native hook failures override callback completion",
          );
      }
      if (mode === "latefail")
        for (const s of data.scenarios)
          for (const a of s.attempts) {
            assert(
              a.steps.some(
                (st) =>
                  st.kind === "step" &&
                  st.status === "PASSED" &&
                  st.calls.length >= 4,
              ),
              "earlier successful step preserved",
            );
            assert(
              a.assertions.some(
                (x) =>
                  !x.passed &&
                  x.expected === 999 &&
                  x.actual === 7 &&
                  a.calls.some((c) => c.id === x.callId),
              ),
              "later failure belongs to its actual response",
            );
          }
      if (process.env.HOOK_ACCEPTANCE) {
        fs.mkdirSync(process.env.HOOK_ACCEPTANCE, { recursive: true });
        fs.writeFileSync(
          path.join(process.env.HOOK_ACCEPTANCE, "report.html"),
          html,
        );
      }
      for (const secret of [
        "hook-client-secret",
        "hook-server-secret",
        "hook-body-secret",
        "hook-xml-secret",
        ...(kind !== "cucumber" ? ["project-policy-value"] : []),
      ])
        assert(!html.includes(secret));
      let contentVerification;
      if (mode.startsWith("forensics")) {
        contentVerification = forensicFixture.verifyModel(data, mode, root);
        if (process.env.FORENSICS_ACCEPTANCE && mode === "forensicsretry") {
          fs.mkdirSync(process.env.FORENSICS_ACCEPTANCE, { recursive: true });
          fs.writeFileSync(
            path.join(process.env.FORENSICS_ACCEPTANCE, "report.html"),
            html,
          );
        }
      }
      const scenarioHookGroups = new Map();
      for (const h of data.scenarios.flatMap((s) =>
        s.attempts.flatMap((a) => a.steps.filter((h) => h.kind === "hook")),
      )) {
        const key = h.phase + "|" + h.text;
        const group = scenarioHookGroups.get(key) ?? {
          phase: h.phase,
          name: h.text,
          executions: 0,
          calls: 0,
          assertions: 0,
          outcomes: {},
        };
        group.executions++;
        group.calls += h.calls.length;
        group.assertions += h.assertions.length;
        group.outcomes[h.status] = (group.outcomes[h.status] ?? 0) + 1;
        scenarioHookGroups.set(key, group);
      }
      if (kind !== "cucumber")
        for (const dir of fs
          .readdirSync(path.join(root, ".cucumber-api-report"))
          .filter((f) => f.startsWith("hooks-")))
          for (const file of fs
            .readdirSync(path.join(root, ".cucumber-api-report", dir))
            .filter((f) => /^[\w-]+\.json$/.test(f) && f !== "options.json"))
            assert(
              !fs
                .readFileSync(
                  path.join(root, ".cucumber-api-report", dir, file),
                  "utf8",
                )
                .includes("project-policy-value"),
              "project privacy applies before private hook evidence is persisted",
            );
      results.push({
        scenarioHooks: [...scenarioHookGroups.values()],
        mode,
        status: data.run.status,
        scenarios: data.scenarios.length,
        contentVerification,
        scenarioCalls: scoped.length,
        scenarioAssertions: data.scenarios.flatMap((s) =>
          s.attempts.flatMap((a) => a.assertions),
        ).length,
        globalCalls: global.length,
        globalAssertions: data.runHooks.flatMap((h) => h.assertions).length,
        hooks: data.runHooks.map((h) => ({
          name: h.text,
          phase: h.phase,
          status: h.status,
          calls: h.calls.length,
          assertions: h.assertions.length,
        })),
      });
    }
    if (kind !== "cucumber" && process.env.HOOK_SHARDS === "1") {
      const shardTrafficStart = received.length;
      for (const n of [1, 2]) {
        await node(
          bin("@playwright/test", "cli.js"),
          ["test", "--shard=" + n + "/2", "--reporter=blob"],
          0,
          {
            HOOK_MODE: "normal",
            PLAYWRIGHT_BLOB_OUTPUT_DIR: path.join(root, "blob-" + n),
          },
        );
        const dir = path.join(root, "blob-" + n),
          files = fs.readdirSync(dir);
        for (const f of files.filter(
          (f) => f.startsWith("api-hooks-") && f.endsWith(".json"),
        ))
          assert(
            !fs
              .readFileSync(path.join(dir, f), "utf8")
              .includes("project-policy-value"),
            "shard companion applies project privacy",
          );
        assert(
          files.some((f) => f.startsWith("api-hooks-") && f.endsWith(".json")),
          "native blob includes sanitized global hook companion",
        );
        for (const f of files.filter(
          (f) => f.endsWith(".zip") || f.startsWith("api-hooks-"),
        )) {
          fs.mkdirSync(path.join(root, "merge-input"), { recursive: true });
          fs.copyFileSync(
            path.join(dir, f),
            path.join(
              root,
              "merge-input",
              n + "-" + f.replace(/^api-hooks-/, "api-hooks-"),
            ),
          );
        }
      }
      // Preserve the hook companion prefix while making shard filenames distinct.
      for (const f of fs
        .readdirSync(path.join(root, "merge-input"))
        .filter((f) => /^\d-api-hooks-/.test(f)))
        fs.renameSync(
          path.join(root, "merge-input", f),
          path.join(root, "merge-input", f.slice(2)),
        );
      write(
        "merge.config.cjs",
        `module.exports={reporter:[['${pkg}/playwright-reporter',{outputDirectory:'reports'}]]}`,
      );
      await node(bin("@playwright/test", "cli.js"), [
        "merge-reports",
        "--config=merge.config.cjs",
        "merge-input",
      ]);
      const merged = model().data;
      assert.deepEqual(
        [
          ...merged.runHooks.flatMap((h) => h.calls),
          ...merged.scenarios.flatMap((s) =>
            s.attempts.flatMap((a) => a.calls),
          ),
        ]
          .map(callTuple)
          .sort(),
        received.slice(shardTrafficStart).sort(),
        "merged scenarios and coordinator/worker hooks contain all actual shard traffic exactly once",
      );
      assert(
        merged.runHooks.some(
          (h) => h.phase === "GLOBAL_SETUP" && h.calls.length === 2,
        ),
        "distributed coordinator setup evidence retained",
      );
      assert(
        merged.runHooks.some(
          (h) => h.phase === "WORKER_FIXTURE" && h.calls.length >= 4,
        ),
        "distributed worker evidence retained",
      );
      assert(
        merged.runHooks.some(
          (h) => h.phase === "GLOBAL_TEARDOWN" && h.calls.length === 2,
        ),
        "distributed coordinator teardown evidence retained",
      );
      assert.equal(
        new Set(merged.runHooks.flatMap((h) => h.calls.map((c) => c.id))).size,
        merged.runHooks.flatMap((h) => h.calls).length,
        "global records are not duplicated by merge",
      );
    }
    if (kind === "cucumber")
      for (const [tag, rows] of Object.entries(selections)) {
        assert.deepEqual(
          (await execute("normal", ["-p", "default", "-p", tag])).rows,
          rows,
          "selected profile native outcomes",
        );
        assert.equal(
          model().data.scenarios.length,
          tag === "smoke" ? 2 : 1,
          "only latest selected scenarios in one replaced report",
        );
      }
    await cli(["rollback", "--yes"]);
    reporterInstalled = false;
    for (const [f, s] of Object.entries(original))
      assert.equal(
        fs.readFileSync(path.join(root, f), "utf8"),
        s,
        "rollback " + f,
      );
    await execute("normal");
    const summary = {
      status: "PASSED",
      platform: process.platform,
      architecture: process.arch,
      osRelease: os.release(),
      node: process.version,
      framework: kind,
      pw,
      cuc,
      bdd,
      language: ts ? "TypeScript" : "JavaScript",
      module: esm ? "ESM" : "CommonJS",
      consumer: root,
      results,
    };
    write("hook-verification.json", JSON.stringify(summary, null, 2));
    if (process.env.HOOK_RESULTS)
      fs.copyFileSync(
        path.join(root, "hook-verification.json"),
        process.env.HOOK_RESULTS,
      );
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
