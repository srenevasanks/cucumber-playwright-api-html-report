const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
(async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    await context.setOffline(true);
    const page = await context.newPage(),
      errors = [],
      external = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!/^(file:|data:)/.test(r.url())) external.push(r.url());
    });
    const file = path.resolve(process.argv[2]);
    await page.goto(pathToFileURL(file).href);
    await page.locator("#scenarioTotal").waitFor();
    const selected = await page.evaluate(() => {
      const data = JSON.parse(
        document.querySelector("#report-data").textContent,
      );
      const failure = data.scenarios.find(
        (s) =>
          s.status === "FAILED" &&
          s.attempts.at(-1)?.assertions.some((a) => !a.passed && a.callId),
      );
      const scenario =
        failure ?? data.scenarios.find((s) => s.attempts.at(-1)?.calls.length);
      const attempt = scenario.attempts.at(-1);
      const assertion = failure
        ? attempt.assertions.find((a) => !a.passed && a.callId)
        : undefined;
      return {
        id: scenario.id,
        callId: assertion?.callId ?? attempt.calls[0].id,
        failed: Boolean(failure),
      };
    });
    const screenshot = (name) =>
      page.screenshot({ path: path.join(path.dirname(file), name + ".png") });
    await screenshot("dashboard");
    await page.locator("#failedNav").click();
    await screenshot("failed");
    await page.locator("#featuresNav").click();
    assert(await page.locator(".feature-card").count());
    await page
      .locator(selected.failed ? "#failedNav" : "#scenariosNav")
      .click();
    await page
      .locator(".feature-group")
      .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
    const scenario = page.locator(
      `.scenario-card[data-scenario-id=${JSON.stringify(selected.id)}]`,
    );
    await scenario.locator(".scenario-summary").click();
    await scenario.locator(".scenario-content").waitFor();
    await page
      .locator(".attempt-details,.execution-step")
      .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
    const link = scenario.locator(
      `.call-link[data-call-id=${JSON.stringify(selected.callId)}]`,
    );
    await link.scrollIntoViewIfNeeded();
    await link.focus();
    if (selected.failed) await screenshot("failed");
    const y = await page.evaluate(() => scrollY);
    await link.click();
    await page.locator("#details").waitFor({ state: "visible" });
    if (selected.failed) {
      assert.equal(
        await page.locator("#requestTab").getAttribute("aria-selected"),
        "true",
      );
      await page.locator("#assertionsTab").click();
      const evidence = await page.locator("#assertionsPanel").innerText();
      assert(evidence.includes("999") && evidence.includes("7"));
      assert(evidence.includes("FAIL"));
      await page.locator("#responseTab").click();
      assert(
        (await page.locator("#responsePanel").innerText()).includes(
          '"value": 7',
        ),
      );
    }
    for (const tab of ["request", "response", "assertions"]) {
      await page.locator("#" + tab + "Tab").click();
      assert((await page.locator("#" + tab + "Panel").innerText()).length > 0);
    }
    await screenshot("request-details");
    await page.locator("#requestTab").click();
    await page.locator("#copyCurl").click();
    const curl = await page.evaluate(() => navigator.clipboard.readText());
    assert(curl.startsWith("curl "));
    for (const secret of [
      "client-secret-value",
      "server-secret-value",
      "query-secret-value",
      "body-secret-value",
    ])
      assert(!curl.includes(secret));
    await page.keyboard.press("Escape");
    assert(!(await page.locator("#details").isVisible()));
    assert(await link.evaluate((n) => n === document.activeElement));
    assert(Math.abs((await page.evaluate(() => scrollY)) - y) <= 1);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(
      "Offline dashboard, Features, Scenarios, Failed, details, tabs, sanitized cURL, Escape/focus/scroll: PASSED",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
