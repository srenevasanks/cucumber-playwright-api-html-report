const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process");
const { run } = require("../scripts/run.cjs"),
  { read } = require("./check.cjs"),
  { createServer } = require("../scripts/server.cjs");
const root = path.resolve(__dirname, ".."),
  testing = path.resolve(root, "../../work/cucumber-testing"),
  review = path.join(testing, "mixed-review");
fs.mkdirSync(review, { recursive: true });
async function main() {
  const result = await run("mixed", {
    tags: "@test and @cucumber and @regression",
  });
  assert.equal(result.code, 1, "Intentional failure must preserve exit 1");
  assert(result.report);
  const m = read(result.report),
    summary = m.summary;
  assert.deepEqual(summary.outcomes, {
    PASSED: 11,
    FAILED: 20,
    SKIPPED: 6,
    PENDING: 1,
    UNDEFINED: 1,
    AMBIGUOUS: 1,
  });
  assert.equal(m.scenarios.length, 40);
  assert.equal(summary.attempts, 61);
  assert.equal(summary.calls, 175);
  const messages = fs
    .readFileSync(path.join(result.artifacts, "messages.ndjson"), "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
  const { getWorstTestStepResult } = await import("@cucumber/messages");
  const { cleanText } = await import("../dist/safety.js");
  const cases = new Map(
    messages.filter((e) => e.testCase).map((e) => [e.testCase.id, e.testCase]),
  );
  const starts = messages
    .filter((e) => e.testCaseStarted)
    .map((e) => e.testCaseStarted);
  assert.equal(
    new Set(starts.map((s) => cases.get(s.testCaseId).pickleId)).size,
    40,
  );
  for (const s of m.scenarios) {
    assert.equal(s.featureId, m.features[0].id);
    for (const a of s.attempts) {
      const actual = messages
        .filter((e) => e.testStepFinished?.testCaseStartedId === a.id)
        .map((e) => e.testStepFinished);
      assert.equal(
        a.status,
        getWorstTestStepResult(actual.map((e) => e.testStepResult)).status,
      );
      assert.deepEqual(
        a.steps.map((st) => st.id),
        cases
          .get(starts.find((x) => x.id === a.id).testCaseId)
          .testSteps.map((x) => x.id),
      );
      for (const st of a.steps) {
        const native = actual.find(
          (x) => x.testStepId === st.id,
        ).testStepResult;
        assert.equal(st.status, native.status);
        if (st.status === "FAILED") {
          assert(st.error);
          assert.equal(
            st.error,
            cleanText(
              (native.exception?.message ?? native.message ?? "").split(
                /\n\s+at /,
              )[0],
              { secretValues: ["SYNTHETIC_TEXT_SECRET"] },
            ),
          );
        }
        for (const c of st.calls) assert(a.calls.some((x) => x.id === c.id));
        for (const c of st.assertions.filter((x) => x.callId))
          assert(a.calls.some((x) => x.id === c.callId));
      }
    }
    assert.equal(s.status, s.attempts.at(-1).status);
  }
  assert.deepEqual(m.features[0].outcomes, summary.outcomes);
  assert.equal(m.features[0].scenarios, 40);
  const reasons = m.scenarios.flatMap((s) =>
    s.attempts.flatMap((a) =>
      a.steps.filter((x) => x.skipReason).map((x) => x.skipReason),
    ),
  );
  assert.deepEqual(
    [...reasons].sort(),
    [
      "Not applicable",
      "Test data unavailable",
      "Environment unavailable",
      "Prerequisite not satisfied",
      "Explicitly skipped",
    ].sort(),
  );
  const before = m.scenarios.find(
    (s) => s.name === "Before hook failure skips remaining steps",
  );
  assert.equal(before.status, "FAILED");
  assert(
    before.attempts.every((a) =>
      a.steps
        .filter((s) => s.kind === "step")
        .every(
          (s) =>
            s.status === "SKIPPED" &&
            s.skipContext.includes("Diagnostic prerequisite hook") &&
            !s.skipReason,
        ),
    ),
  );
  const none = m.scenarios.find(
    (s) => s.name === "Failure before any API request",
  );
  assert(none.attempts.every((a) => a.calls.length === 0));
  const retry = m.scenarios.find(
    (s) => s.name === "Initially fails and passes on retry",
  );
  assert.equal(retry.status, "PASSED");
  assert.deepEqual(
    retry.attempts.map((a) => a.status),
    ["FAILED", "PASSED"],
  );
  assert.equal(summary.transportErrors, 4);
  assert.equal(summary.statuses["No response"], 4);
  const skippedWorkers = new Set(
    m.scenarios
      .filter((s) => s.status === "SKIPPED")
      .flatMap((s) => s.attempts.map((a) => a.worker)),
  );
  assert(skippedWorkers.size > 1);
  assert.equal(m.execution.timestamp, new Date(m.run.started).toISOString());
  assert(path.basename(result.report).startsWith("test_cucumber_regression_"));
  const {
    expressionName,
    executionIdentity,
    writeExecutionReport,
    reportConfiguration,
  } = await import("../dist/output.js");
  assert.equal(
    expressionName("@test and @cucumber and @regression"),
    "test_cucumber_regression",
  );
  const collision = path.join(testing, "naming-collisions");
  fs.mkdirSync(collision, { recursive: true });
  const fixed = new Date("2026-11-22T07:02:45Z"),
    id = executionIdentity(
      "@test and @cucumber and @regression",
      "test",
      fixed,
    );
  assert.equal(id.filename, "test_cucumber_regression_20261122_123245.html");
  const one = writeExecutionReport(
    collision,
    id,
    () => "first historical report",
  );
  const two = writeExecutionReport(
    collision,
    executionIdentity(id.expression, "test", fixed),
    () => "second report",
  );
  assert.notEqual(one, two);
  assert.equal(
    fs.readFileSync(path.join(collision, one), "utf8"),
    "first historical report",
  );
  assert.equal(expressionName(""), "cucumber_execution");
  assert.notEqual(expressionName("@a or @b"), expressionName("@b or @a"));
  for (const expression of [
    "@a and (@b or not @c)",
    "(@a or @b) and not @c",
    "@../../unsafe or @x",
    "@" + "verylong".repeat(40),
  ])
    assert(/^[a-zA-Z0-9_-]{1,110}$/.test(expressionName(expression)));
  assert.equal(
    reportConfiguration({}, ["node", "unknown.js"]).formatOptions.apiReport
      .effectiveTagExpression,
    null,
  );
  // Real CLI/config integration: preserve actual selection, multiple --tags and config tags.
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const names = [];
  try {
    const cli = path.resolve(
      path.dirname(require.resolve("@cucumber/cucumber")),
      "../bin/cucumber.js",
    );
    for (const tags of [
      "",
      "@smoke",
      "@negative and @normal",
      "@regression and not @comprehensive",
      "(@normal and @negative) or (@smoke and not @comprehensive)",
      "@normal and not (@negative or @workflow)",
    ]) {
      const target = path.join(testing, "naming-cli");
      fs.mkdirSync(target, { recursive: true });
      const before = new Set(fs.readdirSync(target));
      const args = [
        cli,
        ...(tags
          ? ["--tags", tags]
          : ["--name", "^Successful authentication$"]),
        "--parallel",
        "2",
        "--format-options",
        JSON.stringify({ apiReport: { outputDirectory: target } }),
      ];
      const code = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, args, {
          cwd: root,
          env: {
            ...process.env,
            API_URL: "http://127.0.0.1:" + server.address().port,
          },
          stdio: "ignore",
        });
        child.on("error", reject);
        child.on("exit", resolve);
      });
      assert.equal(code, 0);
      const added = fs.readdirSync(target).filter((x) => !before.has(x));
      assert.equal(added.length, 1);
      const model = read(path.join(target, added[0]));
      assert.equal(model.execution.expression, tags || null);
      assert(added[0].startsWith(expressionName(tags) + "_"));
      assert.equal(model.execution.name, expressionName(tags));
      assert.equal(model.title, "Cucumber + Playwright API Report");
      if (tags === "@smoke") assert.equal(model.scenarios.length, 1);
      if (tags === "@regression and not @comprehensive") {
        assert.equal(model.scenarios.length, 0);
        assert.deepEqual(model.summary.outcomes, {});
      }
      if (tags.startsWith("(@normal")) assert.equal(model.scenarios.length, 5);
      names.push({
        expression: tags,
        filename: added[0],
        scenarios: model.scenarios.length,
      });
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
  // Verify merge of configuration tags and repeated CLI arguments with Cucumber's own merge functions.
  const cucumberArgv = [
    process.execPath,
    path.resolve("node_modules/@cucumber/cucumber/bin/cucumber.js"),
    "--tags",
    "@normal",
    "--tags",
    "not @negative",
  ];
  const resolved = reportConfiguration({ tags: "@smoke" }, cucumberArgv);
  assert.equal(
    resolved.formatOptions.apiReport.effectiveTagExpression,
    "(@smoke) and (@normal) and (not @negative)",
  );
  await browserChecks(result.report, m, review);
  const record = {
    report: result.report,
    exit: result.code,
    features: m.features.length,
    scenarios: m.scenarios.length,
    summary,
    reasons,
    skippedWorkers: [...skippedWorkers],
    naming: names,
    collision: { one, two },
    assertions:
      "Native Messages scenario/step status, error, retry and aggregation checks passed",
  };
  fs.writeFileSync(
    path.join(review, "validation.json"),
    JSON.stringify(record, null, 2),
  );
  console.log(JSON.stringify(record, null, 2));
}
async function browserChecks(report, model, out) {
  const { chromium } = await import("playwright"),
    { pathToFileURL } = require("node:url"),
    http = require("node:http");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1100 },
      colorScheme: "light",
    });
    await context.setOffline(true);
    const page = await context.newPage(),
      errors = [],
      network = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!/^(file:|data:)/.test(r.url())) network.push(r.url());
    });
    const file = pathToFileURL(report).href,
      theme = page.locator("#theme");
    await page.goto(file);
    assert.equal(model.title, "Cucumber + Playwright API Report");
    assert.equal(await page.title(), model.title);
    assert.equal(await page.locator("#reportTitle").innerText(), model.title);
    assert(
      (await page.locator("#executedTags").innerText()).includes(
        "@test and @cucumber and @regression",
      ),
    );
    assert((await page.locator("#run").innerText()).includes("IST"));
    assert.equal(await page.locator("#percent").innerText(), "27.5%");
    assert(
      await page
        .locator(".summary-card")
        .evaluateAll((cards) =>
          cards.every((c) =>
            [...c.children].every(
              (n) =>
                n.getBoundingClientRect().bottom <=
                c.getBoundingClientRect().bottom,
            ),
          ),
        ),
    );
    await page.screenshot({ path: path.join(out, "dashboard.png") });
    const themeResults = {};
    async function dark() {
      return page.locator("body").evaluate((n) => n.classList.contains("dark"));
    }
    const bounds = await theme.boundingBox();
    for (const mode of ["light", "dark"]) {
      if ((await dark()) !== (mode === "dark")) await theme.click();
      await theme.hover();
      await page.waitForTimeout(200);
      const style = await theme.evaluate((n) => ({
        color: getComputedStyle(n).color,
        background: getComputedStyle(n).backgroundColor,
        opacity: getComputedStyle(n).opacity,
        icon: [...n.querySelectorAll("svg")].filter(
          (x) => Number(getComputedStyle(x).opacity) > 0.5,
        ).length,
      }));
      const luminance = (color) => {
        const rgb = color
          .match(/[\d.]+/g)
          .slice(0, 3)
          .map((x) => Number(x) / 255)
          .map((x) =>
            x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4,
          );
        return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      };
      const fg = luminance(style.color),
        bg = luminance(style.background);
      const contrast = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      assert(contrast >= 3, "Theme icon hover contrast must be at least 3:1");
      style.contrast = contrast;
      assert.notEqual(style.color, style.background);
      assert.equal(style.opacity, "1");
      assert.equal(style.icon, 1);
      assert.deepEqual(await theme.boundingBox(), bounds);
      await page.screenshot({ path: path.join(out, "theme-" + mode + ".png") });
      await theme.focus();
      assert(await theme.evaluate((n) => n === document.activeElement));
      await page.keyboard.press("Space");
      assert.equal(await dark(), mode !== "dark");
      assert.equal(
        await theme.getAttribute("aria-pressed"),
        String(mode !== "dark"),
      );
      assert(
        await theme.evaluate(
          (n) =>
            n.matches(":focus-visible") &&
            getComputedStyle(n).outlineStyle === "solid",
        ),
      );
      await page.keyboard.press("Enter");
      assert.equal(await dark(), mode === "dark");
      themeResults[mode] = { hover: style, keyboard: "Space and Enter passed" };
    }
    await page.reload();
    themeResults.fileRefresh = await dark();
    assert.equal(themeResults.fileRefresh, true);
    const second = path.join(out, "same-package-second.html");
    fs.copyFileSync(report, second);
    await page.goto(pathToFileURL(second).href);
    themeResults.fileCrossFileDark = await dark();
    await page.goto(file);
    await theme.click();
    assert.equal(await dark(), false);
    await page.reload();
    assert.equal(await dark(), false);
    themeResults.fileLightRefresh = true;
    await page.goto(pathToFileURL(second).href);
    themeResults.fileCrossFileLight = !(await dark());
    await page.goto(file);
    await page.locator("#failedNav").click();
    await page.locator("#search").fill("HTTP 200 with wrong body value");
    await page
      .locator(".feature-group")
      .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
    await page.locator(".scenario-summary").click();
    const select = page.getByLabel("Scenario attempt", { exact: true });
    await select.selectOption({ index: 0 });
    const link = page
      .locator(".step-requests .call-link")
      .filter({ hasText: "#2 GET /value" });
    await page
      .locator(".execution-step[data-kind=hook]")
      .evaluateAll((nodes) => nodes.forEach((n) => (n.open = false)));
    await page
      .locator(".scenario-summary")
      .evaluate((n) => n.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: path.join(out, "failed.png") });
    await link.evaluate((n) => {
      for (let p = n.parentElement; p; p = p.parentElement)
        if (p.tagName === "DETAILS") p.open = true;
    });
    await link.click();
    await page.locator("#responseTab").click();
    assert((await page.locator("#responsePanel").innerText()).includes("200"));
    assert(
      (await page.locator("#responsePanel").innerText()).includes('"value": 7'),
    );
    await page.locator("#assertionsTab").click();
    assert(
      (await page.locator("#assertionsPanel").innerText()).includes("999"),
    );
    await page.screenshot({ path: path.join(out, "request-details.png") });
    await page.keyboard.press("Escape");
    await page.locator("#reset").click();
    await page.locator("#scenariosNav").click();
    for (const [status, n] of Object.entries(model.summary.outcomes)) {
      await page.locator("#scenarioStatus").selectOption(status);
      assert.equal(await page.locator(".scenario-card").count(), n);
    }
    await page.locator("#scenarioStatus").selectOption("SKIPPED");
    await page
      .locator(".scenario-card")
      .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
    await page.waitForFunction(
      () =>
        document.querySelectorAll(".scenario-content").length ===
        document.querySelectorAll(".scenario-card").length,
    );
    await page
      .locator(".execution-step,.attempt-details")
      .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
    assert(
      (await page.locator(".scenario-content").allTextContents())
        .join("\n")
        .includes("Skip reason: Not applicable"),
    );
    assert(
      (await page.locator(".scenario-content").allTextContents())
        .join("\n")
        .includes("Reason not provided"),
    );
    await page
      .locator(".execution-step[data-kind=hook]")
      .evaluateAll((nodes) => nodes.forEach((n) => (n.open = false)));
    await page
      .locator(".scenario-summary")
      .first()
      .evaluate((n) => n.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: path.join(out, "skipped.png") });
    await page.locator("#scenarioStatus").selectOption("");
    await page.locator("#featuresNav").click();
    assert(
      (await page.locator(".feature-card").innerText()).includes(
        "40 scenarios",
      ),
    );
    assert.equal(await page.locator("#requestsNav").count(), 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
    const recovered = path.join(testing, "runs/interrupt/recovered.html");
    if (fs.existsSync(recovered)) {
      const partial = read(recovered);
      assert.equal(partial.run.status, "UNKNOWN");
      await page.goto(pathToFileURL(recovered).href);
      assert.equal(await page.locator("#runStatus").innerText(), "UNKNOWN");
      await page.locator("#scenariosNav").click();
      await page.locator("#scenarioStatus").selectOption("UNKNOWN");
      assert.equal(
        await page.locator(".scenario-card").count(),
        partial.scenarios.filter((s) => s.status === "UNKNOWN").length,
      );
      themeResults.interruptedReport =
        "Explicitly recovered partial run opened offline as UNKNOWN";
    }
    // OS preference and storage-denied behavior remain functional.
    const denied = await browser.newContext({ colorScheme: "dark" });
    await denied.setOffline(true);
    await denied.addInitScript(() =>
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("Denied", "SecurityError");
        },
      }),
    );
    const blocked = await denied.newPage();
    await blocked.goto(file);
    assert(
      await blocked
        .locator("body")
        .evaluate((n) => n.classList.contains("dark")),
    );
    await blocked.locator("#theme").click();
    assert(
      !(await blocked
        .locator("body")
        .evaluate((n) => n.classList.contains("dark"))),
    );
    themeResults.blockedStorage =
      "OS dark preference and interactive switching passed";
    // Same HTTP origin, two distinct report URLs; all assets are inline.
    const html = fs.readFileSync(report);
    const server = http.createServer((req, res) => {
      res.setHeader("content-type", "text/html");
      res.end(html);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
      const web = await browser.newContext({ colorScheme: "light" }),
        p = await web.newPage(),
        base = "http://127.0.0.1:" + server.address().port;
      await p.goto(base + "/first.html");
      await p.locator("#theme").click();
      await p.reload();
      assert(
        await p.locator("body").evaluate((n) => n.classList.contains("dark")),
      );
      await p.goto(base + "/second.html");
      assert(
        await p.locator("body").evaluate((n) => n.classList.contains("dark")),
      );
      await p.locator("#theme").click();
      await p.goto(base + "/first.html");
      assert(
        !(await p
          .locator("body")
          .evaluate((n) => n.classList.contains("dark"))),
      );
      themeResults.httpOrigin =
        "Dark reload, cross-report dark and subsequent light preference passed";
      await web.close();
    } finally {
      await new Promise((r) => server.close(r));
    }
    fs.writeFileSync(
      path.join(out, "theme-browser.json"),
      JSON.stringify(
        {
          browser: await browser.version(),
          offline: true,
          errors,
          network,
          themeResults,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
}
exports.browserChecks = browserChecks;
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
