// Explicit synthetic volume fixtures; never presented as real API execution evidence.
const path = require("node:path"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { performance } = require("node:perf_hooks");
(async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const results = [];
    for (const n of [10, 100, 500, 1000]) {
      const t = performance.now();
      await page.goto(
        pathToFileURL(
          path.resolve(
            "../../work/cucumber-testing/runs/volume/" + n + ".html",
          ),
        ).href,
      );
      await page.locator("#scenariosNav").click();
      await page
        .locator(".feature-group")
        .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
      assert.equal(
        await page.locator(".scenario-card").count(),
        Math.min(n, 100),
      );
      const start = performance.now();
      await page.locator("#search").fill("no-such-record");
      await page.waitForFunction(
        () => document.querySelectorAll(".scenario-card").length === 0,
      );
      const filterMs = performance.now() - start;
      assert(filterMs < 5000);
      results.push({ scenarios: n, calls: n * 5, loadMs: start - t, filterMs });
    }
    await page.locator("#search").fill("");
    await page.locator("#next").click();
    assert((await page.locator("#page").innerText()).includes("Page 2 / 10"));
    const out = path.resolve(
      "../../work/cucumber-testing/validation/universal-performance.json",
    );
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
