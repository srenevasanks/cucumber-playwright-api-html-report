const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url"),
  { createServer } = require("../scripts/server.cjs"),
  { read } = require("./check.cjs"),
  { browserChecks } = require("./mixed.cjs");
const root = path.resolve(__dirname, ".."),
  out = path.resolve(root, "../../work/cucumber-testing/jmeter-review");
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
  await reviewBrowser(report, m);
  await compareReference(report);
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
async function reviewBrowser(report, model) {
  const { chromium } = await import("playwright"),
    b = await chromium.launch({ channel: "chrome" });
  try {
    const c = await b.newContext({
      viewport: { width: 1600, height: 1100 },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    await c.setOffline(true);
    const p = await c.newPage(),
      errors = [],
      network = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (!/^(file:|data:)/.test(r.url())) network.push(r.url());
    });
    await p.goto(pathToFileURL(report).href);
    await p.locator("#scenariosNav").click();
    assert(
      await p
        .locator(
          ".feature-group,.scenario-card,.execution-step,.attempt-details",
        )
        .evaluateAll((ns) => ns.every((n) => !n.open)),
    );
    await p.screenshot({ path: path.join(out, "collapsed.png") });
    assert.equal(await p.locator(".feature-group").count(), 0);
    assert.equal(
      await p.locator(".scenario-summary:visible").count(),
      model.scenarios.length,
    );
    const example = model.scenarios.find(
        (s) => s.name === "Successful authentication",
      ),
      card = p.locator('[data-scenario-id="' + example.id + '"]');
    await card.locator(".scenario-summary").click();
    await card.locator(".scenario-content").waitFor();
    assert(
      await card
        .locator(".execution-step")
        .evaluateAll((ns) => ns.every((n) => !n.open)),
    );
    await card.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(out, "hierarchy.png") });
    let opened = 0,
      requestShot = false,
      assertionShot = false;
    const importer = require(
      path.resolve(
        "../../work/cucumber-testing/curl-import-check/node_modules/curl-to-postmanv2",
      ),
    );
    for (const s of model.scenarios) {
      const card = p.locator('[data-scenario-id="' + s.id + '"]');
      if (!(await card.evaluate((n) => n.open)))
        await card.locator(".scenario-summary").click();
      await card.locator(".scenario-content").waitFor();
      for (const a of s.attempts) {
        if (s.attempts.length > 1)
          await card
            .getByLabel("Scenario attempt", { exact: true })
            .selectOption(a.id);
        assert.equal(await card.locator(".call-link").count(), a.calls.length);
        for (const st of a.steps) {
          const step = card.locator('[data-step-id="' + st.id + '"]');
          assert.equal(
            await step.locator("summary .api-indicator").count(),
            st.calls.length ? 1 : 0,
          );
          if (st.calls.length)
            assert.equal(
              await step.locator(".api-indicator").innerText(),
              "API ×" + st.calls.length,
            );
          if (st.calls.length && !(await step.evaluate((n) => n.open)))
            await step.locator("summary").click();
          for (const call of st.calls) {
            const link = step.locator(
              '.call-link[data-call-id="' + call.id + '"]',
            );
            await link.focus();
            const scroll = await p.evaluate(() => scrollY);
            await link.click();
            await p.locator("#details").waitFor({ state: "visible" });
            assert.deepEqual(
              await p.locator("#requestPanel h3").allTextContents(),
              ["API Name", "Endpoint", "Method", "Headers", "Body"],
            );
            assert.deepEqual(
              await p
                .locator("#detailTabs button")
                .allTextContents()
                .then((xs) => xs.map((x) => x.trim())),
              ["Request", "Response", "Assertions"],
            );
            assert.equal(
              await p
                .locator(
                  "#copyExchange,#showScenario,#scenarioPanel,#details select",
                )
                .count(),
              0,
            );
            assert(await p.locator("#copyCurl").isVisible());
            assert(await p.locator("#copyCurl").isEnabled());
            assert(
              await p
                .locator("#copyCurl")
                .evaluate(
                  (n) =>
                    n.getBoundingClientRect().top >=
                    document
                      .querySelector("#dialogBody")
                      .getBoundingClientRect().top,
                ),
            );
            assert(/^https?:\/\//.test(call.url));
            await p.locator("#copyCurl").click();
            const curl = await p.evaluate(() => navigator.clipboard.readText());
            assert(importer.validate(curl).result);
            await p.locator("#responseTab").click();
            assert.deepEqual(
              await p.locator("#responsePanel h3").allTextContents(),
              ["Latency", "Status", "Headers", "Body"],
            );
            await p.locator("#assertionsTab").click();
            const linked = a.assertions.filter((x) => x.callId === call.id);
            assert.equal(
              await p.locator(".assertion-table tbody tr").count(),
              linked.length,
            );
            if (!linked.length)
              assert(
                (await p.locator("#assertionsPanel").innerText()).includes(
                  "No assertions recorded for this request.",
                ),
              );
            if (
              call.method === "POST" &&
              call.url.endsWith("/auth") &&
              !requestShot
            ) {
              await p.locator("#requestTab").click();
              await p.screenshot({ path: path.join(out, "request.png") });
              await p.locator("#responseTab").click();
              await p.screenshot({ path: path.join(out, "response.png") });
              requestShot = true;
            }
            if (
              !assertionShot &&
              linked.some((a) => !a.passed && a.expected === 999)
            ) {
              await p.locator("#assertionsTab").click();
              await p.screenshot({ path: path.join(out, "assertions.png") });
              assertionShot = true;
            }
            if (opened % 3 === 0)
              await p
                .getByRole("button", {
                  name: "Close Request Details",
                  exact: true,
                })
                .click();
            else if (opened % 3 === 1) await p.keyboard.press("Escape");
            else await p.mouse.click(3, 3);
            await p.waitForFunction(
              () => !document.querySelector("#details").open,
            );
            assert(await link.evaluate((n) => n === document.activeElement));
            assert(Math.abs((await p.evaluate(() => scrollY)) - scroll) < 2);
            assert(await step.evaluate((n) => n.open));
            opened++;
          }
        }
      }
    }
    assert.equal(opened, 175);
    assert.equal(await p.evaluate(() => globalThis.PWNED), undefined);
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
    await p.setViewportSize({ width: 768, height: 1024 });
    assert(
      await p.locator("body").evaluate((n) => n.scrollWidth <= innerWidth),
    );
    fs.writeFileSync(
      path.join(out, "browser.json"),
      JSON.stringify(
        {
          openedRequests: opened,
          defaultCollapsed: "features, scenarios, steps and retry details",
          apiIndicators: "only owning steps/hooks",
          requestSections: [
            "Copy as cURL",
            "API Name",
            "Endpoint",
            "Method",
            "Headers",
            "Body",
          ],
          responseSections: ["Latency", "Status", "Headers", "Body"],
          clipboardPostmanSyntax: "all 175 passed",
          closing:
            "X, Escape, backdrop; expanded state, focus and scroll preserved",
          errors,
          network,
        },
        null,
        2,
      ),
    );
  } finally {
    await b.close();
  }
}
async function compareReference(report) {
  const { chromium } = await import("playwright");
  const reference =
    "C:/Users/Admin/Downloads/apps/apache-jmeter-5.6.3/bin/a_basics_report_htmlReport_2026_06_20_14_03.html";
  const comparison = path.join(out, "comparison.html");
  fs.writeFileSync(
    comparison,
    '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#e5e9f2;font:14px system-ui}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;height:100vh}section{display:flex;flex-direction:column}h2{font-size:14px;margin:8px 12px}iframe{flex:1;width:100%;border:0}</style><div class="grid"><section><h2>Original JMeter reference</h2><iframe id="reference" src="' +
      pathToFileURL(reference).href +
      '"></iframe></section><section><h2>Cucumber report — same viewport</h2><iframe id="own" src="' +
      pathToFileURL(report).href +
      '"></iframe></section></div>',
  );
  const b = await chromium.launch({ channel: "chrome", headless: false });
  try {
    const ctx = await b.newContext({ viewport: { width: 1920, height: 1100 } });
    await ctx.setOffline(true);
    const p = await ctx.newPage();
    await p.goto(pathToFileURL(comparison).href);
    const ref = p.frameLocator("#reference"),
      own = p.frameLocator("#own");
    await ref.locator("#req-panel").waitFor({ state: "attached" });
    const frame = p
      .frames()
      .find((f) => f.url() === pathToFileURL(reference).href);
    await frame.evaluate(() => {
      const pick = (list) => {
        for (const s of list) {
          if (s.url && s.method === "POST") return s.id;
          if (s.children) {
            const id = pick(s.children);
            if (id) return id;
          }
        }
      };
      openModal(pick(samples));
    });
    await ref.locator(".modal.show").waitFor({ state: "visible" });
    await p.waitForTimeout(350);
    await own.locator("#scenariosNav").click();
    await own.locator("#search").fill("Successful authentication");
    await own.locator(".scenario-summary").click();
    await own.locator(".scenario-content").waitFor();
    const st = own.locator(".execution-step").filter({
      has: own
        .locator("summary")
        .filter({ hasText: "I authenticate with valid credentials" }),
    });
    await st.locator("summary").click();
    await st.locator(".call-link").click();
    await p.screenshot({ path: path.join(out, "comparison-request.png") });
    assert.deepEqual(
      await own.locator("#requestPanel h3").allTextContents(),
      await ref.locator("#req-panel h3").allTextContents(),
    );
    await ref.locator("#tab-res").click();
    await own.locator("#responseTab").click();
    await p.screenshot({ path: path.join(out, "comparison-response.png") });
    assert.deepEqual(
      await own.locator("#responsePanel h3").allTextContents(),
      await ref.locator("#res-panel h3").allTextContents(),
    );
    fs.writeFileSync(
      path.join(out, "comparison.json"),
      JSON.stringify(
        {
          viewport: { width: 1920, height: 1100 },
          reference,
          requestSections: "matched original buildReqHtml",
          responseSections: "matched original buildResHtml",
          modal:
            "80% width, max 900px, 90vh; 15px body and 15px/20px header; pre blocks and overlaid Copy controls",
          originalScripts:
            "only executed in original reference frame; never imported into Cucumber report",
        },
        null,
        2,
      ),
    );
  } finally {
    await b.close();
  }
}
exports.reviewBrowser = reviewBrowser;
exports.compareReference = compareReference;
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
