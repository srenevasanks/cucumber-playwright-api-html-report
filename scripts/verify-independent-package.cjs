const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");
const repo = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
function option(name) {
  const i = args.indexOf(name);
  if (i < 0 || !args[i + 1]) throw Error("Required: " + name);
  return path.resolve(args[i + 1]);
}
const tarball = option("--tarball"),
  work = option("--work"),
  acceptance = option("--acceptance");
const existingConsumer = args.includes("--consumer")
  ? option("--consumer")
  : undefined;
const consumer = existingConsumer ?? path.join(work, "consumer"),
  evidence = path.join(work, "evidence");
const npmCli = process.env.npm_execpath;
assert(npmCli, "Run through npm run verify:independent");
const sha = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
function snapshot(root, prefix = "") {
  const result = {};
  for (const n of fs.readdirSync(path.join(root, prefix))) {
    if (
      [
        "node_modules",
        "compiled",
        "reports",
        "report-history",
        ".cucumber-api-report",
      ].includes(n)
    )
      continue;
    const rel = path.join(prefix, n),
      f = path.join(root, rel);
    if (fs.statSync(f).isDirectory())
      Object.assign(result, snapshot(root, rel));
    else result[rel] = sha(f);
  }
  return result;
}
async function execute(label, argv, { expected = 0, env = {} } = {}) {
  let log = "";
  const code = await new Promise((resolve, reject) => {
    const p = spawn(process.execPath, argv, {
      cwd: consumer,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    p.stdout.on("data", (b) => (log += b));
    p.stderr.on("data", (b) => (log += b));
    p.on("error", reject);
    p.on("exit", resolve);
  });
  fs.writeFileSync(path.join(evidence, label + ".txt"), log);
  assert.equal(code, expected, label + " failed:\n" + log);
  return log;
}
const npm = (label, argv, options) =>
  execute(label, [npmCli, ...argv], options);
const cli = (label, argv, options) =>
  npm(
    label,
    ["exec", "--offline", "--", "cucumber-playwright-api-html-report", ...argv],
    options,
  );
function readReport(file) {
  return JSON.parse(
    fs
      .readFileSync(file, "utf8")
      .split('<script id="report-data" type="application/json">')[1]
      .split("</script>")[0],
  );
}
async function run(phase) {
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: consumer,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let ready = "";
  const url = await new Promise((resolve, reject) => {
    server.stdout.on("data", (b) => {
      ready += b;
      try {
        resolve(JSON.parse(ready.trim()).url);
      } catch {}
    });
    server.on("error", reject);
    server.on("exit", (code) =>
      reject(Error("API exited before ready: " + code)),
    );
  });
  const message = path.join(evidence, phase + ".ndjson");
  try {
    await npm(
      phase,
      [
        "exec",
        "--offline",
        "--",
        "cucumber-js",
        "--tags",
        "@acceptance",
        "--format",
        "message:" + path.relative(consumer, message).replaceAll("\\", "/"),
      ],
      { env: { API_URL: url } },
    );
  } finally {
    server.kill();
  }
  const events = fs
      .readFileSync(message, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse),
    starts = events
      .filter((e) => e.testCaseStarted)
      .map((e) => e.testCaseStarted);
  assert.equal(starts.length, 7);
  assert(
    events
      .filter((e) => e.testStepFinished)
      .every((e) => e.testStepFinished.testStepResult.status === "PASSED"),
  );
  const pickles = new Map(
    events.filter((e) => e.pickle).map((e) => [e.pickle.id, e.pickle.name]),
  );
  const cases = new Map(
    events.filter((e) => e.testCase).map((e) => [e.testCase.id, e.testCase]),
  );
  const names = starts
    .map((s) => pickles.get(cases.get(s.testCaseId).pickleId))
    .sort();
  return {
    events,
    starts,
    cases,
    names,
    attachments: events.filter((e) => e.attachment).length,
  };
}
function verifyModel(m, native) {
  assert.equal(m.title, "Cucumber + Playwright API Report");
  assert.equal(m.schema, "cucumber-playwright-api-html-report");
  assert.deepEqual(m.summary.outcomes, { PASSED: 7 });
  assert.equal(m.features.length, 3);
  assert.equal(m.summary.calls, 20);
  assert.equal(m.summary.steps.PASSED, 32);
  assert.equal(m.summary.hooks.PASSED, 14);
  assert.equal(m.summary.attempts, 7);
  assert.deepEqual(m.summary.statuses, { 200: 9, 201: 4, 204: 4, 404: 3 });
  const assertions = m.scenarios.flatMap((s) =>
    s.attempts.flatMap((a) => a.assertions),
  );
  assert.equal(assertions.length, 24);
  assert(assertions.every((v) => v.passed && v.callId));
  let laterStepLinks = 0;
  for (const s of m.scenarios)
    for (const a of s.attempts)
      for (const st of a.steps) {
        const result = native.events.find(
          (e) =>
            e.testStepFinished?.testCaseStartedId === a.id &&
            e.testStepFinished.testStepId === st.id,
        )?.testStepFinished.testStepResult;
        assert.equal(st.status, result?.status);
        for (const c of st.calls)
          for (const phase of ["started", "complete"])
            assert(
              native.events.some(
                (e) =>
                  e.attachment?.testCaseStartedId === a.id &&
                  e.attachment.testStepId === st.id &&
                  (() => {
                    try {
                      const v = JSON.parse(e.attachment.body);
                      return v.id === c.id && v.phase === phase;
                    } catch {
                      return false;
                    }
                  })(),
              ),
            );
        for (const v of st.assertions) {
          assert(
            native.events.some(
              (e) =>
                e.attachment?.testCaseStartedId === a.id &&
                e.attachment.testStepId === st.id &&
                (() => {
                  try {
                    return JSON.parse(e.attachment.body).id === v.id;
                  } catch {
                    return false;
                  }
                })(),
            ),
          );
          const callOwner = a.steps.find((step) =>
            step.calls.some((c) => c.id === v.callId),
          );
          assert(callOwner);
          if (callOwner.id !== st.id) laterStepLinks++;
        }
      }
  assert(
    laterStepLinks > 0,
    "Subsequent Then assertions must retain their original response link",
  );
  const all = m.scenarios.flatMap((s) => s.attempts.flatMap((a) => a.calls));
  assert.equal(new Set(all.map((c) => c.id)).size, 20);
  assert(all.some((c) => c.response.body?.value?.role === "operator"));
  assert(all.some((c) => c.response.body?.value?.name === "Reading lamp"));
  assert(all.some((c) => c.response.body?.value?.error === "record missing"));
  return {
    assertions: 24,
    calls: 20,
    scenarios: 7,
    hooks: 14,
    steps: 32,
    laterStepLinks,
  };
}
async function browserCheck(report, m, installed) {
  const requireConsumer = createRequire(path.join(consumer, "package.json")),
    { chromium } = requireConsumer("playwright");
  const { buildCurl } = await import(
    pathToFileURL(path.join(installed, "dist/curl.js")).href
  );
  const browser = await chromium.launch();
  const errors = [],
    requests = [];
  let opened = 0,
    rows = 0;
  try {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1100 },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    await context.setOffline(true);
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!/^(file:|data:)/.test(r.url())) requests.push(r.url());
    });
    await page.goto(pathToFileURL(report).href);
    assert.equal(await page.title(), "Cucumber + Playwright API Report");
    assert.equal(
      await page.locator("#reportTitle").innerText(),
      "Cucumber + Playwright API Report",
    );
    assert.equal(
      await page.locator(".report-subtitle").innerText(),
      "Cucumber Playwright API HTML Report",
    );
    assert(
      (await page.locator("#scenarioTotal").innerText()).includes(
        "7 scenarios",
      ),
    );
    await page.locator("#featuresNav").click();
    assert.equal(await page.locator(".feature-group").count(), 3);
    await page.locator("#scenariosNav").click();
    assert.equal(await page.locator(".scenario-card").count(), 7);
    for (const s of m.scenarios) {
      const card = page.locator('[data-scenario-id="' + s.id + '"]');
      await card.locator(".scenario-summary").click();
      await card.locator(".scenario-content").waitFor();
      const a = s.attempts[0];
      assert.equal(await card.locator(".call-link").count(), a.calls.length);
      for (const c of a.calls) {
        const link = card.locator('[data-call-id="' + c.id + '"]');
        await link.evaluate((n) => {
          for (let p = n.parentElement; p; p = p.parentElement)
            if (p.tagName === "DETAILS") p.open = true;
        });
        await link.focus();
        await link.click();
        await page.locator("#details").waitFor({ state: "visible" });
        await page.locator("#requestTab").click();
        assert.deepEqual(
          await page.locator("#requestPanel h3").allTextContents(),
          [
            "API Name",
            "Endpoint",
            "Method",
            "Observed request / trace / correlation identifiers",
            "Execution context",
            "Query parameters",
            "Headers",
            "Body",
            ...(c.request.body.value !== undefined ? ["Raw content"] : []),
          ],
        );
        await page.locator("#copyCurl").click();
        await page.waitForFunction(
          () =>
            document.querySelector("#copyCurl")?.dataset.copyResult ===
            "success",
        );
        const expected = buildCurl(c).command;
        let observed;
        for (let i = 0; i < 30; i++) {
          observed = await page.evaluate(
            async () => await navigator.clipboard.readText(),
          );
          if (observed === expected) break;
          await new Promise((r) => setTimeout(r, 100));
        }
        assert.equal(observed, expected, "Native clipboard cURL mismatch");
        await page.locator("#responseTab").click();
        assert(
          (await page.locator("#responsePanel").innerText()).includes(
            String(c.response.status),
          ),
        );
        await page.locator("#assertionsTab").click();
        const linked = a.assertions.filter((v) => v.callId === c.id);
        assert.equal(
          await page.locator(".assertion-table tbody tr").count(),
          linked.length,
        );
        for (const v of linked) {
          const cells = await page
            .locator('[data-assertion-id="' + v.id + '"]')
            .locator("td")
            .allTextContents();
          assert(cells[0].includes(v.subject));
          assert.equal(
            cells[1].trim(),
            typeof v.expected === "string"
              ? v.expected
              : JSON.stringify(v.expected, null, 2),
          );
          assert.equal(
            cells[2].trim(),
            typeof v.actual === "string"
              ? v.actual
              : JSON.stringify(v.actual, null, 2),
          );
          assert.equal(cells[3].trim(), "PASS");
          rows++;
        }
        await page.keyboard.press("Escape");
        await page.locator("#details").waitFor({ state: "hidden" });
        assert(await link.evaluate((n) => document.activeElement === n));
        opened++;
      }
    }
    await page.locator("#search").fill("expected 404");
    assert.equal(await page.locator(".scenario-card").count(), 1);
    await page.locator("#reset").click();
    await page.locator("#failedNav").click();
    assert.equal(await page.locator(".scenario-card").count(), 0);
    await page.locator("#dashboardNav").click();
    const dark = await page
      .locator("body")
      .evaluate((n) => n.classList.contains("dark"));
    await page.locator("#theme").click();
    await page.reload();
    assert.equal(
      await page.locator("body").evaluate((n) => n.classList.contains("dark")),
      !dark,
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    assert.equal(opened, 20);
    assert.equal(rows, 24);
    return {
      status: "PASSED",
      version: await browser.version(),
      offline: true,
      opened,
      assertionRows: rows,
      nativeClipboardChecks: opened,
      errors,
      externalRequests: requests,
    };
  } finally {
    await browser.close();
  }
}
(async () => {
  if (process.env.REQUIRE_MACOS === "1") {
    assert.equal(process.platform, "darwin");
    assert.equal(process.env.VERIFY_RUNNER_ENVIRONMENT, "github-hosted");
    assert.equal(process.env.VERIFY_RUNNER_OS, "macOS");
  }
  if (!existingConsumer)
    assert(!fs.existsSync(consumer), "Verification requires a fresh consumer");
  else
    assert(
      fs.existsSync(path.join(consumer, "package.json")),
      "Existing consumer package.json is required",
    );
  fs.mkdirSync(evidence, { recursive: true });
  fs.mkdirSync(acceptance, { recursive: true });
  assert.equal(
    fs.readdirSync(acceptance).filter((n) => n.endsWith(".html")).length,
    0,
  );
  if (!existingConsumer) {
    fs.cpSync(path.join(repo, "tests/fixtures/independent-api"), consumer, {
      recursive: true,
    });
    assert(!fs.existsSync(path.join(consumer, "node_modules")));
  }
  assert(
    !fs.existsSync(
      path.join(consumer, "node_modules/cucumber-playwright-api-html-report"),
    ),
    "Baseline must precede renamed reporter installation",
  );
  assert(
    !JSON.parse(fs.readFileSync(path.join(consumer, "package.json")))
      .devDependencies["cucumber-playwright-api-html-report"],
  );
  await npm("baseline-install", ["ci", "--no-audit", "--no-fund"]);
  await npm("baseline-build", ["run", "build"]);
  const baseline = await run("baseline");
  assert.equal(baseline.attachments, 0);
  const original = snapshot(consumer);
  await npm("tarball-install", [
    "install",
    "--save-dev",
    tarball,
    "--no-audit",
    "--no-fund",
  ]);
  const installed = path.join(
    consumer,
    "node_modules/cucumber-playwright-api-html-report",
  );
  assert(!fs.lstatSync(installed).isSymbolicLink());
  const packageVersion = JSON.parse(
    fs.readFileSync(path.join(installed, "package.json")),
  ).version;
  assert.equal(
    packageVersion,
    JSON.parse(fs.readFileSync(path.join(repo, "package.json"))).version,
  );
  const beforePlan = snapshot(consumer);
  await cli("setup-plan", ["setup", "--dry-run"]);
  assert.deepEqual(snapshot(consumer), beforePlan);
  await cli("setup-needs-approval", ["setup"], { expected: 1 });
  assert.deepEqual(snapshot(consumer), beforePlan);
  await cli("setup", ["setup", "--yes", "--diagnostic-errors"]);
  const applied = snapshot(consumer);
  assert(
    (await cli("idempotence", ["setup", "--yes"])).includes(
      "Already configured",
    ),
  );
  assert.deepEqual(snapshot(consumer), applied);
  const instrumented = await run("instrumented");
  assert.deepEqual(instrumented.names, baseline.names);
  const reportNames = fs.readdirSync(path.join(consumer, "reports"));
  assert.equal(reportNames.length, 1);
  verifyModel(
    readReport(path.join(consumer, "reports", reportNames[0])),
    instrumented,
  );
  const state = JSON.parse(
    fs.readFileSync(path.join(consumer, ".cucumber-api-report/active.json")),
  );
  for (const e of state.entries)
    if (e.backup)
      assert.equal(
        sha(path.join(consumer, ".cucumber-api-report", e.backup)),
        e.before,
      );
  await cli("rollback", ["rollback", "--yes"]);
  const restored = snapshot(consumer);
  for (const [file, hash] of Object.entries(original))
    if (!["package.json", "package-lock.json"].includes(file))
      assert.equal(restored[file], hash, "Original file changed: " + file);
  for (const e of state.entries)
    if (e.before === null) assert(!fs.existsSync(path.join(consumer, e.file)));
  assert(
    !fs.existsSync(path.join(consumer, ".cucumber-api-report/active.json")),
  );
  const afterRollback = await run("after-rollback");
  assert.deepEqual(afterRollback.names, baseline.names);
  assert.equal(afterRollback.attachments, 0);
  await cli("final-setup", ["setup", "--yes", "--diagnostic-errors"]);
  const final = await run("final-acceptance");
  assert.deepEqual(final.names, baseline.names);
  const names = fs.readdirSync(path.join(consumer, "reports"));
  assert.equal(names.length, 1);
  const report = path.join(consumer, "reports", names[0]),
    m = readReport(report),
    totals = verifyModel(m, final),
    html = fs.readFileSync(report, "utf8");
  for (const secret of [
    "synthetic-password",
    "synthetic-access",
    "operator@example.test",
  ])
    assert(!html.includes(secret), "Credential in final HTML");
  assert(!html.includes("Initialize automatic API evidence"));
  assert(!html.includes("Finalize automatic API evidence"));
  const normalize = (h) =>
    h.replace(
      /(<script id="report-data" type="application\/json">)[\s\S]*?(<\/script>)/,
      "$1DATA$2",
    );
  assert.equal(
    normalize(html),
    normalize(
      fs.readFileSync(path.join(installed, "dist/report.html"), "utf8"),
    ),
  );
  assert.equal(
    fs.readFileSync(path.join(installed, "dist/report.html"), "utf8"),
    fs.readFileSync(path.join(repo, "dist/report.html"), "utf8"),
  );
  const browser = await browserCheck(report, m, installed);
  const target = path.join(acceptance, path.basename(report));
  fs.copyFileSync(report, target);
  assert.equal(
    fs.readdirSync(acceptance).filter((n) => n.endsWith(".html")).length,
    1,
  );
  const result = {
    status: "PASSED",
    platform: process.platform,
    os: os.type(),
    release: os.release(),
    arch: process.arch,
    node: process.version,
    runnerEnvironment: process.env.VERIFY_RUNNER_ENVIRONMENT ?? "local",
    version: packageVersion,
    tarballSha256: sha(tarball),
    baselineScenarios: 7,
    afterScenarios: 7,
    ...totals,
    setup: {
      approvalRequired: true,
      dryRunReadOnly: true,
      backupsVerified: true,
      idempotent: true,
    },
    rollback: {
      originalSourceBytes: true,
      generatedFilesRemoved: true,
      unmodifiedSuitePassed: true,
    },
    requestAssertionNativeOwnership: true,
    redaction: "PASSED",
    designUnchanged: true,
    report: path.basename(target),
    browser,
  };
  fs.writeFileSync(
    path.join(acceptance, "verification.json"),
    JSON.stringify(result, null, 2),
  );
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## macOS independent tarball verification\n\nPASSED on ${result.platform}/${result.arch}, Node ${result.node}.\n\n7/7 scenarios; 20 real API calls; 24 real assertions; 14 genuine hooks. Approval, backups, idempotence, exact rollback, redaction, native cURL clipboard and offline HTML checks passed. One final HTML is retained.\n`,
    );
  console.log(JSON.stringify(result, null, 2));
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
