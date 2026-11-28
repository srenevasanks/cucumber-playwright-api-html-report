const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  { pathToFileURL } = require("node:url");
const { createServer } = require("../scripts/server.cjs"),
  { read } = require("./check.cjs");
const root = path.resolve(__dirname, ".."),
  out = path.resolve(root, "../../work/cucumber-testing/popup-review");
fs.mkdirSync(out, { recursive: true });
async function main() {
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  let exit,
    log = "";
  const cli = path.resolve(
    path.dirname(require.resolve("@cucumber/cucumber")),
    "../bin/cucumber.js",
  );
  const args = [
    cli,
    "--profile",
    "validation",
    "../../work/cucumber-testing/popup-source/association.feature",
    "--tags",
    "@popup-validation",
    "--import",
    "examples-build/steps/popup-validation.js",
    "--retry",
    "1",
    "--parallel",
    "2",
    "--format",
    "./dist/formatter.js:" +
      path.relative(root, path.join(out, "report.html")).replaceAll("\\", "/"),
    "--format",
    "message:" +
      path
        .relative(root, path.join(out, "messages.ndjson"))
        .replaceAll("\\", "/"),
    "--format-options",
    JSON.stringify({
      apiReport: {
        safeBodyKeys: ["value", "status", "name", "note"],
        secretValues: [
          "SYNTHETIC_TEXT_SECRET",
          "SYNTHETIC_BODY_SECRET",
          "SYNTHETIC_COOKIE_SECRET",
          "SYNTHETIC_QUERY_SECRET",
        ],
        diagnosticErrorMessages: true,
        textBodies: true,
      },
    }),
  ];
  try {
    exit = await new Promise((resolve, reject) => {
      const p = spawn(process.execPath, args, {
        cwd: root,
        env: {
          ...process.env,
          API_URL: "http://127.0.0.1:" + server.address().port,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      p.stdout.on("data", (b) => (log += b));
      p.stderr.on("data", (b) => (log += b));
      p.on("error", reject);
      p.on("exit", resolve);
    });
  } finally {
    await new Promise((r) => server.close(r));
  }
  fs.writeFileSync(path.join(out, "console.txt"), log);
  assert.equal(exit, 1, log);
  const m = read(path.join(out, "report.html"));
  assert.equal(m.scenarios.length, 7);
  assert.deepEqual(m.summary.outcomes, { PASSED: 5, FAILED: 2 });
  assert.equal(m.summary.attempts, 10);
  const find = (name) => m.scenarios.find((s) => s.name.includes(name));
  const same = find("same step").attempts[0];
  assert(
    same.steps.some(
      (st) => st.calls.length === 1 && st.assertions.length === 3,
    ),
  );
  const multi = find("earlier response").attempts[0],
    first = multi.calls.find(
      (c) => new URL(c.url, "http://local").pathname === "/value",
    );
  assert(first);
  const status404 = multi.calls.find((c) => c.response.status === 404);
  assert(status404);
  assert.equal(multi.assertions.filter((a) => a.callId === first.id).length, 4);
  assert.equal(
    multi.assertions.filter((a) => a.callId === status404.id).length,
    1,
  );
  assert(
    multi.steps
      .filter(
        (st) =>
          st.assertions.length &&
          st.text !== "popup validates with a fresh request",
      )
      .every((st) => st.calls.length === 0),
  );
  assert(
    multi.steps.some(
      (st) =>
        st.text === "popup validates with a fresh request" &&
        st.calls.length === 1 &&
        st.assertions.length === 1,
    ),
  );
  const json = find("JSONPath").attempts[0];
  assert(
    json.assertions.some(
      (a) =>
        a.subject === "$.value" &&
        !a.passed &&
        a.expected === 999 &&
        a.actual === 7,
    ),
  );
  const xml = find("XML XPath").attempts[0];
  assert(
    xml.assertions.some(
      (a) =>
        a.subject === "/customer/name/text()" &&
        a.expected.value === "John" &&
        a.actual.value === "John" &&
        a.passed,
    ),
  );
  const no = find("Unassociated").attempts[0];
  assert.equal(no.calls.length, 0);
  assert(no.assertions.every((a) => !a.callId));
  const retry = find("Retry contains");
  assert.deepEqual(
    retry.attempts.map((a) => a.status),
    ["FAILED", "PASSED"],
  );
  assert.deepEqual(
    retry.attempts.map(
      (a) =>
        a.calls.find(
          (c) =>
            c.response.status === 400 ||
            new URL(c.url, "http://local").pathname.startsWith("/status/"),
        ).response.status,
    ),
    [400, 200],
  );
  await browser(path.join(out, "report.html"), m, false);
  fs.writeFileSync(
    path.join(out, "focused-validation.json"),
    JSON.stringify(
      {
        exit,
        scenarios: 7,
        outcomes: m.summary.outcomes,
        attempts: 10,
        cases: [
          "same-step request/assertions",
          "When request and multiple Then assertions",
          "explicit earlier response after a second request",
          "failed JSONPath $.value: expected 999 actual 7",
          "XPath /customer/name/text(): John",
          "header, text, regex and time assertions",
          "step-only assertion without a request",
          "different retry responses: 400 then 200",
          "JSON/XML/HTML/text/empty/malformed/binary safe display",
        ],
        checks: "passed",
      },
      null,
      2,
    ),
  );
  console.log(
    "Focused genuine Cucumber popup validations passed: 7 scenarios, 10 attempts, 5 passed, 2 intentionally failed.",
  );
}
async function browser(file, m, primary) {
  const { chromium } = await import("playwright"),
    b = await chromium.launch({ channel: "chrome" });
  try {
    const ctx = await b.newContext({
      viewport: { width: 1600, height: 1100 },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    await ctx.setOffline(true);
    const page = await ctx.newPage(),
      errors = [],
      network = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!/^(file:|data:)/.test(r.url())) network.push(r.url());
    });
    await page.goto(pathToFileURL(file).href);
    await page.locator("#scenariosNav").click();
    let opened = 0,
      failedScreenshot = false;
    for (let i = 0; i < m.scenarios.length; i++) {
      const scenario = m.scenarios[i],
        card = page.locator(".scenario-card").nth(i);
      await card.locator(".scenario-summary").click();
      await card.locator(".scenario-content").waitFor();
      const select = card.getByLabel("Scenario attempt", { exact: true });
      for (const a of scenario.attempts) {
        await card
          .locator(".attempt-details")
          .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
        if (scenario.attempts.length > 1) await select.selectOption(a.id);
        const links = card.locator(".call-link");
        assert.equal(
          await links.count(),
          a.calls.length,
          "A call must be rendered exactly once, only under its owner",
        );
        assert(
          await links.evaluateAll((nodes) =>
            nodes.every(
              (n) =>
                n.closest(".step-requests") &&
                n.dataset.ownerStepId ===
                  n.closest(".execution-step").dataset.stepId,
            ),
          ),
        );
        for (const c of a.calls) {
          const own = card.locator('.call-link[data-call-id="' + c.id + '"]');
          await own.evaluate((n) => {
            for (let p = n.parentElement; p; p = p.parentElement)
              if (p.tagName === "DETAILS") p.open = true;
          });
          await own.focus();
          const scroll = await page.evaluate(() => scrollY);
          await own.click();
          await page.locator("#details").waitFor({ state: "visible" });
          assert.deepEqual(
            await page
              .locator("#detailTabs [role=tab]")
              .allTextContents()
              .then((xs) => xs.map((x) => x.trim())),
            ["Request", "Response", "Assertions"],
          );
          assert.equal(
            await page
              .locator(
                "#showScenario,#scenarioPanel,#details .scenario-card,#details select",
              )
              .count(),
            0,
          );
          await page.locator("#requestTab").click();
          const req = await page.locator("#requestPanel").innerText();
          assert.deepEqual(
            await page.locator("#requestPanel h3").allTextContents(),
            ["API Name", "Endpoint", "Method", "Headers", "Body"],
          );
          assert(req.includes("Copy as cURL"));
          await page.locator("#responseTab").click();
          assert.deepEqual(
            await page.locator("#responsePanel h3").allTextContents(),
            ["Latency", "Status", "Headers", "Body"],
          );
          const response = await page.locator("#responsePanel").innerText();
          assert(!response.includes("Response metadata"));
          await page.locator("#assertionsTab").click();
          const linked = a.assertions.filter((x) => x.callId === c.id);
          assert.equal(
            await page.locator(".assertion-table tbody tr").count(),
            linked.length,
          );
          for (const item of linked) {
            const row = page.locator('[data-assertion-id="' + item.id + '"]');
            const cells = await row.locator("td").allTextContents();
            assert(cells[0].includes(item.description));
            assert.equal(
              cells[1],
              typeof item.expected === "string"
                ? item.expected
                : JSON.stringify(item.expected, null, 2),
            );
            assert.equal(
              cells[2],
              typeof item.actual === "string"
                ? item.actual
                : JSON.stringify(item.actual, null, 2),
            );
            assert.equal(cells[3], item.passed ? "PASS" : "FAIL");
            const st = a.steps.find((st) =>
              st.assertions.some((x) => x.id === item.id),
            );
            assert(cells[0].includes((st.keyword || "") + st.text));
          }
          if (!linked.length)
            assert(
              (await page.locator("#assertionsPanel").innerText()).includes(
                "No assertions recorded for this request.",
              ),
            );
          if (
            primary &&
            !failedScreenshot &&
            linked.some((x) => !x.passed && x.expected === 999)
          ) {
            await page.screenshot({ path: path.join(out, "assertions.png") });
            await page.locator("#requestTab").click();
            await page.screenshot({ path: path.join(out, "request.png") });
            await page.locator("#responseTab").click();
            await page.screenshot({ path: path.join(out, "response.png") });
            failedScreenshot = true;
          }
          await page
            .locator("#dialogHeader")
            .click({ position: { x: 100, y: 20 } });
          assert(await page.locator("#details").isVisible());
          if (opened % 3 === 0)
            await page
              .getByRole("button", {
                name: "Close Request Details",
                exact: true,
              })
              .click();
          else if (opened % 3 === 1) await page.keyboard.press("Escape");
          else await page.mouse.click(4, 4);
          await page.waitForFunction(
            () => !document.querySelector("#details").open,
          );
          assert(await own.evaluate((n) => n === document.activeElement));
          assert(Math.abs((await page.evaluate(() => scrollY)) - scroll) < 2);
          assert(await card.evaluate((n) => n.open));
          opened++;
        }
      }
    }
    if (primary) {
      await page.locator("#search").fill("HTTP 200 with wrong body value");
      await page
        .locator(".feature-group")
        .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
      const card = page.locator(".scenario-card");
      await card.locator(".scenario-summary").click();
      await card.locator(".scenario-content").waitFor();
      await card
        .getByLabel("Scenario attempt", { exact: true })
        .selectOption({ index: 0 });
      await card
        .locator(".execution-step[data-kind=hook]")
        .evaluateAll((nodes) => nodes.forEach((n) => (n.open = false)));
      await card
        .locator(".execution-step[data-status=FAILED]")
        .filter({ hasText: "the response value is 999" })
        .locator("summary")
        .click()
        .catch(() => {});
      const st = card
        .locator(".execution-step[data-status=FAILED]")
        .filter({ hasText: "the response value is 999" });
      if (!(await st.evaluate((n) => n.open)))
        await st.locator("summary").click();
      await card
        .locator(".scenario-summary")
        .evaluate((n) => n.scrollIntoView({ block: "start" }));
      await page.screenshot({
        path: path.join(out, "scenario-without-duplicates.png"),
      });
    }
    assert.equal(await page.evaluate(() => globalThis.PWNED), undefined);
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
    fs.writeFileSync(
      path.join(out, primary ? "primary-browser.json" : "focused-browser.json"),
      JSON.stringify(
        {
          file,
          offline: true,
          openedRequests: opened,
          allThreeTabs: "passed",
          assertionSourceAndValues: "passed",
          closeXEscapeBackdrop: "passed",
          insideClick: "stayed open",
          focusScrollExpandedState: "preserved",
          noDuplicateCalls: "passed",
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
exports.browser = browser;
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
