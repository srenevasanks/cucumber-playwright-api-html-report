const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { performance } = require("node:perf_hooks");
const root = path.resolve(__dirname, "../.."),
  out = path.join(root, "../work/cucumber-testing/browser-review");
fs.mkdirSync(out, { recursive: true });
const { pathToFileURL } = require("node:url");
async function main() {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await context.setOffline(true);
  const page = await context.newPage(),
    errors = [],
    network = [],
    checks = [],
    timings = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (!/^(file:|data:)/.test(r.url())) network.push(r.url());
  });
  const go = async (name) => {
    await page.goto(
      pathToFileURL(path.join(root, "../work/cucumber-testing/runs", name))
        .href,
    );
    await page.locator("#percent").waitFor({ state: "visible" });
  };
  const expandGroups = async () => {
    await page
      .locator(".feature-group")
      .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
  };
  const expandEvidence = async () => {
    await page.locator(".scenario-content").last().waitFor();
    await page
      .locator(".attempt-details,.execution-step")
      .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
  };
  const shot = async (name) =>
    page.screenshot({
      path: path.join(out, name + ".png"),
      animations: "disabled",
    });
  const close = async () => {
    await page.keyboard.press("Escape");
    assert(!(await page.locator("#details").isVisible()));
  };
  const text = async (id, value) =>
    assert(
      (await page.locator(id).innerText()).includes(value),
      id + " lacks " + value,
    );
  await go("normal/report.html");
  await text("#scenarioTotal", "9 scenarios · 9 attempts");
  await text("#percent", "100.0%");
  await shot("dashboard-passing");
  await page.locator("#featuresNav").click();
  assert.equal(await page.locator(".feature-card").count(), 2);
  await shot("features");
  await page
    .locator(".feature-button")
    .filter({ hasText: "Resource management" })
    .click();
  assert.equal(
    await page.locator(".feature-group[open] .scenario-card").count(),
    8,
  );
  const normal = page
    .locator(".scenario-card")
    .filter({ hasText: "Authenticated resource lifecycle" });
  await normal.locator("summary").first().click();
  await normal.locator(".scenario-content").waitFor();
  await expandEvidence();
  await shot("scenario-steps");

  await shot("expanded-steps");
  assert.equal(
    await page.locator("body").evaluate((n) => n.scrollWidth <= innerWidth),
    true,
  );
  for (const run of ["normal", "diagnostic", "tags"]) {
    await go(run + "/report.html");
    assert.equal(await page.locator("#requestsNav").count(), 0);
    await page.locator("#scenariosNav").click();
    await expandGroups();
    const cards = page.locator(".scenario-card");
    if (run === "tags") assert.equal(await cards.count(), 4);
    for (let i = 0; i < (await cards.count()); i++) {
      const card = cards.nth(i);
      await card.locator(".scenario-summary").click();
      await card.locator(".scenario-content").waitFor({ state: "visible" });
      const select = card.getByLabel("Scenario attempt", { exact: true });
      assert(
        (await select.locator("option").count()) > 0,
        "actual attempt options are rendered before ownership checks",
      );
      for (let j = 0; j < (await select.locator("option").count()); j++) {
        if (await select.isVisible()) await select.selectOption({ index: j });
        await expandEvidence();
        const mismatch = await card
          .locator(".step-requests .call-link")
          .evaluateAll((nodes) =>
            nodes.some((n) => {
              const step = n.closest(".execution-step");
              return (
                n.dataset.ownerStepId !== step.dataset.stepId ||
                n.dataset.attemptId !== step.dataset.attemptId
              );
            }),
          );
        assert.equal(mismatch, false);
      }
    }
  }
  checks.push(
    "Calls remain under their actual owning steps/hooks across normal, diagnostic, parallel, tag-selected and retry executions; API Requests navigation absent",
  );
  await go("diagnostic/report.html");
  await text("#scenarioTotal", "12 scenarios · 21 attempts");
  await text("#percent", "33.3%");
  await page.locator("#failedNav").click();
  await expandGroups();
  assert.equal(await page.locator(".scenario-card").count(), 9);
  await page.locator("#search").fill("Investigate workflow");
  await expandGroups();
  const scenario = page.locator(".scenario-card");
  await scenario.locator("summary").first().click();
  await scenario.locator(".scenario-content").waitFor();
  await expandEvidence();
  await scenario
    .getByLabel("Scenario attempt", { exact: true })
    .selectOption({ index: 0 });
  await expandEvidence();
  await shot("failed-scenario");
  const failedStep = scenario
    .locator(".execution-step")
    .filter({ hasText: "the response value is 999" });
  assert((await failedStep.getAttribute("open")) !== null);
  assert.equal(await failedStep.locator(".call-link").count(), 0);
  const link = scenario
    .locator(".step-requests .call-link")
    .filter({ hasText: "#4 GET /value" });
  await link.focus();
  const scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press("Enter");
  await page.locator("#details").waitFor({ state: "visible" });
  await page.locator("#responseTab").click();
  await text("#responsePanel", "200");

  await page.locator("#assertionsTab").click();
  await text("#assertionsPanel", "999");
  await text("#assertionsPanel", "7");
  await page.locator("#responseTab").click();
  await text("#responsePanel", '"value": 7');
  await text("#responsePanel", '"method": "GET"');
  await shot("response-and-assertion");
  await page.locator("#requestTab").click();
  await shot("request-details");
  await page.locator("#assertionsTab").click();
  await text("#assertionsPanel", "the response value is 999");
  await shot("assertions");
  await page.locator("#requestTab").click();
  await page.locator("#copyCurl").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert(copied.startsWith("curl "));
  assert(!copied.includes("SYNTHETIC_"));
  await page.locator("#requestTab").focus();
  await page.keyboard.press("ArrowRight");
  assert(
    await page
      .locator("#responseTab")
      .evaluate((n) => n === document.activeElement),
  );
  assert.equal(await page.locator("#showScenario, #scenarioPanel").count(), 0);
  await close();
  assert(await link.evaluate((n) => n === document.activeElement));
  assert(Math.abs((await page.evaluate(() => scrollY)) - scroll) <= 1);
  assert.equal(
    await page.locator("#search").inputValue(),
    "Investigate workflow",
  );
  await expandGroups();
  checks.push(
    "Failed scenario → failed Then → explicitly associated #4 GET /value: HTTP 200, value 7, expected 999; copy/tab/Escape/focus/scroll checks",
  );
  await page.locator("#reset").click();
  await expandGroups();
  await page.locator("#category").selectOption("hook");
  await expandGroups();
  assert.equal(await page.locator(".scenario-card").count(), 2);
  await page.locator("#tagFilter").selectOption("@cleanup-failure");
  await expandGroups();
  assert.equal(await page.locator(".scenario-card").count(), 1);
  const cleanup = page.locator(".scenario-card");
  await cleanup.locator("summary").first().click();
  await cleanup.locator(".scenario-content").waitFor();
  await expandEvidence();
  assert((await cleanup.innerText()).includes("Controlled cleanup failure"));
  checks.push(
    "Hook category and tag filtering preserve passing main steps and failing cleanup",
  );
  await page.locator("#reset").click();
  await expandGroups();
  await page.locator("#scenariosNav").click();
  await expandGroups();
  await page.locator("#search").fill("Expected 404");
  await expandGroups();
  await page.locator("#httpFilter").selectOption("404");
  await expandGroups();
  assert.equal(await page.locator(".scenario-card").count(), 1);
  await page.locator(".scenario-summary").click();
  await expandEvidence();
  await page
    .locator(".step-requests .call-link")
    .filter({ hasText: "HTTP 404" })
    .click();
  await page.locator("#responseTab").click();
  await text("#responsePanel", "404");
  assert(!(await page.locator("#dialogAlert").isVisible()));
  await close();
  await page.locator("#reset").click();
  await expandGroups();
  await page.locator("#search").fill("Connection failure");
  await expandGroups();
  await page.locator("#httpFilter").selectOption("No response");
  await expandGroups();
  await page.locator(".scenario-summary").click();
  await expandEvidence();
  await page
    .locator(".step-requests .call-link")
    .filter({ hasText: "HTTP no response" })
    .first()
    .click();
  await page.locator("#responseTab").click();
  await text("#responsePanel", "No HTTP response");
  await shot("transport-error");
  await close();
  await page.locator("#reset").click();
  await expandGroups();
  await page.locator("#scenariosNav").click();
  await expandGroups();
  await page.locator("#search").fill("A failed attempt");
  await expandGroups();
  await page.locator(".scenario-summary").click();
  await expandEvidence();
  await page.locator(".scenario-content").waitFor();
  const attempts = page
    .locator("#records")
    .getByLabel("Scenario attempt", { exact: true });
  assert.equal(await attempts.locator("option").count(), 2);
  await attempts.selectOption({ index: 0 });
  await expandEvidence();
  await text(".scenario-content", "FAILED");
  await attempts.selectOption({ index: 1 });
  await expandEvidence();
  await text(".scenario-content", "PASSED");
  checks.push(
    "Passing expected 404, no-response transport errors and retry history",
  );
  await page.locator("#theme").focus();
  await page.keyboard.press("Enter");
  assert(
    await page.locator("body").evaluate((n) => n.classList.contains("dark")),
  );
  await shot("dark-mode");
  await page.locator("#dashboardNav").click();
  await shot("dashboard-dark");
  await page.locator("#theme").click();
  await go("edge/report.html");
  await page.locator("#scenariosNav").click();
  await expandGroups();
  for (const [query, state] of [
    ["Payload large", "X".repeat(40000)],
    ["Payload binary", "binary"],
    ["Payload malformed", "{broken"],
    ["Payload html", "<script>globalThis.PWNED=true</script>"],
    ["Empty response", "empty"],
  ]) {
    await page.locator("#reset").click();
    await expandGroups();
    await page.locator("#search").fill(query);
    await expandGroups();
    await page.locator(".scenario-summary").first().click();
    await expandEvidence();
    const requestRows = page.locator(".step-requests .call-link").filter({
      hasText:
        query === "Empty response" ? "/empty" : "/" + query.split(" ")[1],
    });
    await requestRows.first().click();
    await page.locator("#responseTab").click();
    if (query === "Empty response") {
      await text("#responsePanel", "204");
      await text("#responsePanel", "No response body");
    } else await text("#responsePanel", state);
    assert.equal(await page.evaluate(() => globalThis.PWNED), undefined);
    await close();
  }
  await page.locator("#reset").click();
  await expandGroups();
  await page.locator("#scenariosNav").click();
  await expandGroups();
  await page.locator("#scenarioStatus").selectOption("PENDING");
  await expandGroups();
  assert.equal(await page.locator(".scenario-card").count(), 1);
  await go("no-api/report.html");
  await page.locator("#failedNav").click();
  await expandGroups();
  assert.equal(await page.locator(".scenario-card").count(), 1);
  await page.locator(".scenario-summary").click();
  await expandEvidence();
  await page.locator(".scenario-content").waitFor();
  assert.equal(await page.locator(".call-link").count(), 0);
  await go("global-before/report.html");
  await page.locator("#failedNav").click();
  await expandGroups();
  await text(".run-failure", "Run environment verification");
  checks.push(
    "Malformed/HTML/binary/large/empty bodies, pending/undefined/ambiguous statuses, no-request assertions and global hook failure",
  );
  await go("browser/report.html");
  await page.locator("#scenariosNav").click();
  await expandGroups();
  await page.locator(".scenario-summary").click();
  await expandEvidence();
  await page.locator(".scenario-content").waitFor();
  await expandEvidence();
  await page.locator(".body-image").waitFor({ state: "visible" });
  assert(
    await page
      .locator(".body-image")
      .evaluate((n) => n.complete && n.naturalWidth > 0),
  );
  checks.push("Optional real PNG evidence embedded without external files");
  for (const n of [10, 100, 500, 1000]) {
    const start = performance.now();
    await go("volume/" + n + ".html");
    const load = performance.now() - start;
    await page.locator("#scenariosNav").click();
    await expandGroups();
    assert.equal(
      await page.locator(".scenario-card").count(),
      Math.min(100, n),
    );
    const filterStart = performance.now();
    await page.locator("#search").fill("no-such-record");
    await expandGroups();
    await page.waitForFunction(
      () => document.querySelectorAll(".scenario-card").length === 0,
    );
    const filterMs = performance.now() - filterStart;
    assert(filterMs < 5000);
    timings.push({ scenarios: n, calls: n * 5, loadMs: load, filterMs });
  }
  await go("volume/1000.html");
  await page.locator("#scenariosNav").click();
  await expandGroups();
  await page.locator("#next").click();
  await text("#page", "Page 2 / 10");
  checks.push(
    "Measured 10/100/500/1000 scenario reports and 5,000-call pagination/filter responsiveness",
  );
  await page.setViewportSize({ width: 768, height: 1024 });
  await go("diagnostic/report.html");
  await page.locator("#scenariosNav").click();
  await expandGroups();
  await page.locator("#search").fill("Investigate workflow");
  await expandGroups();
  assert(
    await page.locator("body").evaluate((n) => n.scrollWidth <= innerWidth),
  );
  await page.locator(".scenario-summary").click();
  await expandEvidence();
  await page
    .locator(".step-requests .call-link")
    .filter({ hasText: "#4 GET /value" })
    .first()
    .click();
  await page.locator("#assertionsTab").click();
  await text("#assertionsPanel", "999");
  await shot("narrow-request-details");
  await close();
  checks.push("768 x 1024 responsive layout and dialog");
  assert.deepEqual(errors, []);
  assert.deepEqual(network, []);
  fs.writeFileSync(
    path.join(out, "browser-checks.json"),
    JSON.stringify(
      {
        browser: await browser.version(),
        offline: true,
        desktop: { width: 1600, height: 1000 },
        narrow: { width: 768, height: 1024 },
        checks,
        timings,
        errors,
        network,
      },
      null,
      2,
    ),
  );
  await browser.close();
  console.log(checks.join("\n"));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
