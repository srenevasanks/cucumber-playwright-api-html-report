const fs = require("fs"),
  path = require("path"),
  assert = require("assert/strict"),
  { pathToFileURL } = require("url");
(async () => {
  const { chromium } = await import("playwright"),
    report = path.resolve("reports", fs.readdirSync("reports")[0]),
    m = require("./check.cjs").read(report),
    out = path.resolve("../../work/cucumber-testing/final-20261125"),
    b = await chromium.launch({ channel: "chrome", headless: false });
  try {
    const ctx = await b.newContext({
      viewport: { width: 1600, height: 1100 },
      colorScheme: "light",
    });
    await ctx.setOffline(true);
    const p = await ctx.newPage(),
      errors = [],
      network = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (!r.url().startsWith("file:")) network.push(r.url());
    });
    await p.goto(pathToFileURL(report).href);
    await p.screenshot({ path: path.join(out, "dashboard.png") });
    await p.locator("#featuresNav").click();
    assert.equal(
      await p.locator(".feature-group:visible").count(),
      m.features.length,
    );
    await p.screenshot({ path: path.join(out, "features.png") });
    await p.locator("#scenariosNav").click();
    assert.equal(await p.locator(".scenario-summary:visible").count(), 40);
    assert.equal(await p.locator(".feature-group").count(), 0);
    await p.screenshot({ path: path.join(out, "scenarios.png") });
    await p.locator("#search").fill("Successful authentication");
    await p.locator(".scenario-summary").click();
    await p.locator(".scenario-content").waitFor();
    await p
      .locator(".execution-step")
      .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
    await p.locator(".call-link").filter({ hasText: "POST /auth" }).click();
    assert(await p.locator("#copyCurl").isVisible());
    assert.equal(
      (await p.locator("#copyCurl").innerText()).trim(),
      "Copy as cURL",
    );
    await p.screenshot({ path: path.join(out, "request.png") });
    await p.keyboard.press("Escape");
    await p.locator("#reset").click();
    await p.locator("#failedNav").click();
    await p.locator("#search").fill("HTTP 200 with wrong body value");
    await p
      .locator(".feature-group")
      .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
    await p.locator(".scenario-summary").click();
    await p.locator(".scenario-content").waitFor();
    await p
      .getByLabel("Scenario attempt", { exact: true })
      .selectOption({ index: 0 });
    await p
      .locator(".attempt-details,.execution-step")
      .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
    await p.screenshot({ path: path.join(out, "failed.png") });
    await p.locator(".call-link").filter({ hasText: "#2 GET /value" }).click();
    await p.locator("#responseTab").click();
    const response = await p.locator("#responsePanel").innerText();
    assert(response.includes("200"));
    assert(response.includes('"value": 7'));
    await p.screenshot({ path: path.join(out, "response.png") });
    await p.locator("#assertionsTab").click();
    const text = await p.locator(".assertion-table").innerText();
    assert(text.includes("999"));
    assert(text.includes("7"));
    assert(text.includes("FAIL"));
    await p.screenshot({ path: path.join(out, "assertions.png") });
    await p.keyboard.press("Escape");
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
    fs.writeFileSync(
      path.join(out, "delivery-browser.json"),
      JSON.stringify(
        {
          status: "PASSED",
          report,
          browser: await b.version(),
          viewport: { width: 1600, height: 1100 },
          offline: true,
          screenshots: [
            "dashboard.png",
            "features.png",
            "scenarios.png",
            "failed.png",
            "request.png",
            "response.png",
            "assertions.png",
          ],
          diagnostic:
            "Failed → search HTTP 200 with wrong body value → expand feature/scenario → select Initial execution → expand attempt and When I GET /value → #2 GET /value → Response / Assertions",
          errors,
          network,
        },
        null,
        2,
      ),
    );
    console.log(
      "Final report screenshots and offline Chrome inspection PASSED",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
