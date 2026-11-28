const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url"),
  { createServer } = require("../scripts/server.cjs"),
  { read } = require("./check.cjs"),
  { browserChecks } = require("./mixed.cjs");
const root = path.resolve(__dirname, ".."),
  out = path.resolve(root, "../../work/cucumber-testing/final-review");
fs.mkdirSync(out, { recursive: true });
const secrets = [
  "SYNTHETIC_LABEL_SECRET",
  "SYNTHETIC_QUERY_SECRET",
  "SYNTHETIC_TEXT_SECRET",
  "SYNTHETIC_BODY_SECRET",
  "SYNTHETIC_TOKEN_SECRET",
  "SYNTHETIC_COOKIE_SECRET",
  "SYNTHETIC_HEADER_SECRET",
  "SYNTHETIC_FILE_SECRET",
];
async function main() {
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const cli = path.resolve(
    path.dirname(require.resolve("@cucumber/cucumber")),
    "../bin/cucumber.js",
  );
  const args = [
    cli,
    "--tags",
    "@test and @cucumber and @regression",
    "--retry",
    "1",
    "--parallel",
    "2",
    "--format",
    "message:" +
      path
        .relative(root, path.join(out, "messages.ndjson"))
        .replaceAll("\\", "/"),
    "--format-options",
    JSON.stringify({
      apiReport: {
        diagnosticErrorMessages: true,
        safeBodyKeys: ["name", "status", "value", "note"],
        secretValues: secrets,
        textBodies: true,
      },
    }),
  ];
  let log = "",
    exit;
  try {
    exit = process.env.REVIEW_EXISTING
      ? JSON.parse(fs.readFileSync(path.join(out, "execution.json"), "utf8"))
          .exit
      : await new Promise((resolve, reject) => {
          const child = spawn(process.execPath, args, {
            cwd: root,
            env: {
              ...process.env,
              API_URL: "http://127.0.0.1:" + server.address().port,
            },
            stdio: ["ignore", "pipe", "pipe"],
          });
          child.stdout.on("data", (b) => (log += b));
          child.stderr.on("data", (b) => (log += b));
          child.on("error", reject);
          child.on("exit", resolve);
        });
  } finally {
    await new Promise((r) => server.close(r));
  }
  if (!process.env.REVIEW_EXISTING) {
    fs.writeFileSync(
      path.join(out, "execution.json"),
      JSON.stringify(
        { exit, command: ["npx", "cucumber-js", ...args.slice(1)] },
        null,
        2,
      ),
    );
    fs.writeFileSync(path.join(out, "console.txt"), log);
  }
  assert.equal(exit, 1, log);
  const files = fs.readdirSync(path.join(root, "reports"));
  assert.equal(files.length, 1);
  assert(files[0].endsWith(".html"));
  const report = path.join(root, "reports", files[0]),
    m = read(report);
  assert.deepEqual(m.summary.outcomes, {
    PASSED: 11,
    FAILED: 20,
    SKIPPED: 6,
    PENDING: 1,
    UNDEFINED: 1,
    AMBIGUOUS: 1,
  });
  assert.equal(m.scenarios.length, 40);
  assert.equal(m.summary.attempts, 61);
  assert.equal(m.summary.calls, 175);
  const events = fs
      .readFileSync(path.join(out, "messages.ndjson"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse),
    starts = events
      .filter((e) => e.testCaseStarted)
      .map((e) => e.testCaseStarted),
    cases = new Map(
      events.filter((e) => e.testCase).map((e) => [e.testCase.id, e.testCase]),
    );
  const { getWorstTestStepResult } = await import("@cucumber/messages");
  assert.equal(starts.length, 61);
  assert.equal(
    events.find((e) => e.testRunFinished).testRunFinished.success,
    false,
  );
  assert.deepEqual(
    [...new Set(starts.map((s) => cases.get(s.testCaseId).pickleId))].sort(),
    m.scenarios.map((s) => s.id).sort(),
  );
  const history = [];
  for (const s of m.scenarios) {
    for (const a of s.attempts) {
      const native = events
        .filter((e) => e.testStepFinished?.testCaseStartedId === a.id)
        .map((e) => e.testStepFinished);
      assert.equal(
        a.status,
        getWorstTestStepResult(native.map((e) => e.testStepResult)).status,
      );
      assert.deepEqual(
        a.steps.map((x) => x.id),
        cases
          .get(starts.find((x) => x.id === a.id).testCaseId)
          .testSteps.map((x) => x.id),
      );
      for (const step of a.steps) {
        const actual = native.find(
          (x) => x.testStepId === step.id,
        ).testStepResult;
        assert.equal(step.status, actual.status);
        assert(
          Math.abs(
            step.duration -
              (actual.duration.seconds * 1000 + actual.duration.nanos / 1e6),
          ) < 0.00001,
        );
        if (step.status === "FAILED") assert(step.error);
        for (const call of step.calls) {
          const attachments = events
            .filter(
              (e) =>
                e.attachment?.testCaseStartedId === a.id &&
                e.attachment.mediaType ===
                  "application/vnd.cucumber-playwright-evidence+json",
            )
            .map((e) => ({
              att: e.attachment,
              value: JSON.parse(e.attachment.body),
            }));
          assert(
            attachments.some(
              (x) => x.value.id === call.id && x.att.testStepId === step.id,
            ),
          );
        }
      }
    }
    assert.equal(s.status, s.attempts.at(-1).status);
    if (s.attempts.length > 1)
      history.push({
        scenario: s.name,
        initial: s.attempts[0].status,
        final: s.status,
        attempts: s.attempts.map((a) => ({
          number: a.number,
          status: a.status,
          duration: a.duration,
          calls: a.calls.length,
        })),
      });
  }
  assert.equal(history.length, 21);
  assert.equal(history.filter((h) => h.final === "PASSED").length, 1);
  assert.equal(
    history.filter((h) => h.attempts.every((a) => a.status === "FAILED"))
      .length,
    20,
  );
  assert.deepEqual(m.features[0].outcomes, m.summary.outcomes);
  assert.equal(m.features[0].scenarios, 40);
  assert(!fs.readFileSync(report, "utf8").includes("SYNTHETIC_"));
  await browserChecks(report, m, out);
  await polishChecks(report, m);
  const record = {
    report,
    command: ["npx", "cucumber-js", ...args.slice(1)],
    exit,
    distinctScenarios: 40,
    outcomes: m.summary.outcomes,
    attempts: 61,
    retriedScenarios: 21,
    recoveredScenarios: 1,
    failedEveryAttempt: 20,
    gherkinSteps: m.summary.steps,
    hooks: m.summary.hooks,
    calls: m.summary.calls,
    transportErrors: m.summary.transportErrors,
    history,
    currentDirectoryFiles: files,
    archive: path.join(root, "report-history"),
    checks:
      "Native Cucumber Messages comparisons, counts, durations, selection, final outcomes and request ownership passed",
  };
  fs.writeFileSync(
    path.join(out, "validation.json"),
    JSON.stringify(record, null, 2),
  );
  console.log(JSON.stringify(record, null, 2));
}
async function polishChecks(report, model) {
  const { chromium } = await import("playwright"),
    browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1100 },
      colorScheme: "light",
    });
    await context.setOffline(true);
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(pathToFileURL(report).href);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    const tableTransition = await page.evaluate(async () => {
      const nodes = [
        document.body,
        document.querySelector(".summary-card"),
        document.querySelector(".status-table th"),
      ];
      const read = () =>
        nodes.map((n) => ({
          background: getComputedStyle(n).backgroundColor,
          color: getComputedStyle(n).color,
          border: getComputedStyle(n).borderColor,
        }));
      const before = read();
      document.querySelector("#theme").click();
      read(); // Commit the changed styles before observing rendered frames.
      const middle = await new Promise((resolve, reject) => {
        const started = Date.now();
        const sample = () => {
          const frame = read();
          const timing = document.body
            .getAnimations()
            .find((a) => a.transitionProperty === "background-color")
            ?.effect.getComputedTiming();
          if (
            timing &&
            timing.progress > 0 &&
            timing.progress < 1 &&
            frame[0].background !== before[0].background
          )
            resolve(frame);
          else if (Date.now() - started > 10000)
            reject(new Error("No intermediate theme animation frame observed"));
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await Promise.all(
        document.getAnimations().map((animation) => animation.finished),
      );
      return { before, middle, after: read() };
    });
    fs.writeFileSync(
      path.join(out, "table-transition.json"),
      JSON.stringify(tableTransition, null, 2),
    );
    for (let i = 0; i < tableTransition.before.length; i++) {
      for (const key of ["background", "color", "border"]) {
        assert.notEqual(
          tableTransition.before[i][key],
          tableTransition.after[i][key],
        );
        assert.notEqual(
          tableTransition.middle[i][key],
          tableTransition.before[i][key],
        );
        assert.notEqual(
          tableTransition.middle[i][key],
          tableTransition.after[i][key],
        );
      }
    }
    await page.locator("#theme").click();
    await page.waitForTimeout(250);
    await page.locator("#featuresNav").click();
    await page.screenshot({ path: path.join(out, "features.png") });
    await page.locator(".feature-button").click();
    await page.locator("#scenariosNav").click();
    await page.locator("#search").fill("Successful authenticated API workflow");
    await page.locator(".scenario-summary").click();
    await page.screenshot({ path: path.join(out, "passing.png") });
    const transition = await page.evaluate(async () => {
      const nodes = [
        document.body,
        document.querySelector("main"),
        document.querySelector(".scenario-summary"),
        document.querySelector(".execution-step > summary"),
      ];
      const read = () =>
        nodes.map((n) => ({
          background: getComputedStyle(n).backgroundColor,
          color: getComputedStyle(n).color,
          border: getComputedStyle(n).borderColor,
          top: n.getBoundingClientRect().top,
          height: n.getBoundingClientRect().height,
        }));
      const before = read();
      document.querySelector("#theme").click();
      await new Promise((r) => setTimeout(r, 90));
      const middle = read(),
        icons = [...document.querySelectorAll("#theme svg")].map((n) => ({
          display: getComputedStyle(n).display,
          opacity: Number(getComputedStyle(n).opacity),
        }));
      await new Promise((r) => setTimeout(r, 210));
      return {
        before,
        middle,
        after: read(),
        icons,
        duration: getComputedStyle(document.body).transitionDuration,
      };
    });
    assert.equal(transition.duration, "0.225s");
    assert(
      transition.icons.every(
        (x) => x.display !== "none" && x.opacity > 0 && x.opacity < 1,
      ),
    );
    for (let i = 0; i < transition.before.length; i++) {
      assert.notEqual(
        transition.before[i].background,
        transition.after[i].background,
      );
      assert.notEqual(
        transition.middle[i].background,
        transition.before[i].background,
      );
      assert.notEqual(
        transition.middle[i].background,
        transition.after[i].background,
      );
      assert.equal(transition.before[i].height, transition.after[i].height);
      assert.equal(transition.before[i].top, transition.after[i].top);
    }
    await page.locator("#theme").click();
    await page.waitForTimeout(250);
    await page.locator("#reset").click();
    await page.locator("#search").fill("Initially fails and passes on retry");
    await page.locator(".scenario-summary").click();
    assert(
      (await page.locator(".final-status").innerText()).includes(
        "PASSED AFTER RETRY",
      ),
    );
    assert(
      (await page.locator(".retry-label").innerText()).includes("Recovered"),
    );
    await page.locator(".scenario-content").waitFor();
    await page
      .locator(".attempt-details")
      .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
    const cards = page.locator(".attempt-button");
    assert.equal(await cards.count(), 2);
    assert(
      (await cards.nth(0).innerText()).includes(
        "Attempt 0 · Initial execution",
      ),
    );
    assert((await cards.nth(1).innerText()).includes("Attempt 1 · Retry 1"));
    for (const [index, status] of [
      [0, "FAILED"],
      [1, "PASSED"],
    ]) {
      await cards.nth(index).click();
      await page.waitForTimeout(250);
      const id = await cards.nth(index).getAttribute("data-attempt-id");
      assert.equal(
        await page.locator(".attempt-content").getAttribute("data-attempt-id"),
        id,
      );
      assert(
        (
          await page.locator(".attempt-content > .body-state").innerText()
        ).includes(status),
      );
      assert(
        await page
          .locator(".attempt-content .call-link")
          .evaluateAll(
            (nodes, id) => nodes.every((n) => n.dataset.attemptId === id),
            id,
          ),
      );
      await page.screenshot({
        path: path.join(
          out,
          "retry-" + (index === 0 ? "initial-failed" : "recovered") + ".png",
        ),
      });
    }
    await page.locator("#reset").click();
    await page.locator("#search").fill("Fails on every attempt");
    await page.locator(".scenario-summary").click();
    assert(
      (await page.locator(".retry-label").innerText()).includes(
        "Failed on every attempt",
      ),
    );
    assert(
      (await page.locator(".final-status").innerText()).includes("FAILED"),
    );
    await page.screenshot({ path: path.join(out, "retry-still-failed.png") });
    // All attempts keep request evidence in the selected whole-scenario attempt.
    await page.locator("#reset").click();
    for (let i = 0; i < model.scenarios.length; i++) {
      const card = page.locator(".scenario-card").nth(i);
      if (!(await card.evaluate((n) => n.open)))
        await card.locator(".scenario-summary").click();
      await card.locator(".scenario-content").waitFor();
      const select = card.getByLabel("Scenario attempt", { exact: true });
      for (let j = 0; j < (await select.locator("option").count()); j++) {
        await card
          .locator(".attempt-details")
          .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
        if (model.scenarios[i].attempts.length > 1)
          await select.selectOption({ index: j });
        const id = await select.inputValue();
        assert(
          await card
            .locator(".step-requests .call-link")
            .evaluateAll(
              (nodes, id) =>
                nodes.every(
                  (n) =>
                    n.dataset.attemptId === id &&
                    n.dataset.ownerStepId ===
                      n.closest(".execution-step").dataset.stepId,
                ),
              id,
            ),
        );
      }
    }
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.locator("#search").fill("Initially fails and passes on retry");
    assert(
      await page.locator("body").evaluate((n) => n.scrollWidth <= innerWidth),
    );
    await page.screenshot({ path: path.join(out, "responsive-retry.png") });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator("#theme").click();
    assert.equal(
      await page
        .locator("body")
        .evaluate((n) => getComputedStyle(n).transitionDuration),
      "0s",
    );
    // Stored dark preference is applied in the head, before the body is inserted.
    const initial = await browser.newContext({ colorScheme: "light" });
    await initial.setOffline(true);
    await initial.addInitScript(() => {
      localStorage.setItem("cucumber-playwright-api-html-report.theme", "dark");
      window.firstBodyTheme = null;
      new MutationObserver(() => {
        if (document.body && !window.firstBodyTheme)
          window.firstBodyTheme = {
            dark: document.documentElement.classList.contains("dark"),
            background: getComputedStyle(document.body).backgroundColor,
            duration: getComputedStyle(document.body).transitionDuration,
          };
      }).observe(document, { childList: true, subtree: true });
    });
    const first = await initial.newPage();
    await first.goto(pathToFileURL(report).href);
    const initialPaint = await first.evaluate(() => window.firstBodyTheme);
    assert.equal(initialPaint.dark, true);
    assert.equal(initialPaint.duration, "0s");
    assert.equal(initialPaint.background, "rgb(15, 23, 42)");
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(out, "polish-browser.json"),
      JSON.stringify(
        {
          transition,
          tableTransition,
          initialPaint,
          reducedMotion: "passed",
          attemptIsolation: "all 61 attempts checked in DOM",
          responsive: "768 x 1024 passed",
          errors,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
}
exports.polishChecks = polishChecks;
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
