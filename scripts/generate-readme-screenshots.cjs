const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

async function main() {
  const report = path.resolve(process.argv[2] || "");
  const out = path.resolve(process.argv[3] || "");
  if (!fs.existsSync(report))
    throw new Error("A generated real HTML report is required");
  fs.mkdirSync(out, { recursive: true });
  const html = fs.readFileSync(report, "utf8");
  for (const marker of [
    "synthetic-password",
    "synthetic-access",
    "operator@example.test",
  ]) {
    if (html.includes(marker))
      throw new Error(
        "Public example contains sensitive fixture value: " + marker,
      );
  }
  const dataMatch = html.match(
    /<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/,
  );
  if (!dataMatch)
    throw new Error("Report has no real embedded execution evidence");
  const model = JSON.parse(dataMatch[1]);
  if (model.summary?.outcomes?.PASSED !== 7 || model.summary?.calls !== 20) {
    throw new Error("Unexpected example execution data");
  }
  const assertions = model.scenarios.flatMap((s) =>
    s.attempts.flatMap((a) => a.assertions),
  );
  if (assertions.length !== 24)
    throw new Error("Expected genuine assertion evidence");
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 950 },
    });
    await context.setOffline(true);
    const page = await context.newPage();
    await page.goto(pathToFileURL(report).href);
    if ((await page.title()) !== "Cucumber + Playwright API Report") {
      throw new Error("The report title is not the current approved title");
    }
    await page.locator("#dashboardNav").click();
    await page.screenshot({
      path: path.join(out, "dashboard.png"),
      animations: "disabled",
    });
    await page.locator("#scenariosNav").click();
    const scenario = page.locator(".scenario-card").first();
    await scenario.locator(".scenario-summary").click();
    await scenario.locator(".scenario-content").waitFor();
    const call = scenario.locator(".call-link").first();
    await call.evaluate((n) => {
      for (let p = n.parentElement; p; p = p.parentElement)
        if (p.tagName === "DETAILS") p.open = true;
    });
    await call.click();
    await page.locator("#details").waitFor({ state: "visible" });
    await page.locator("#requestTab").click();
    await page.screenshot({
      path: path.join(out, "request.png"),
      animations: "disabled",
    });
    await page.locator("#responseTab").click();
    await page.screenshot({
      path: path.join(out, "response.png"),
      animations: "disabled",
    });
    await page.locator("#assertionsTab").click();
    if ((await page.locator(".assertion-table tbody tr").count()) < 1) {
      throw new Error("Selected request has no linked assertion evidence");
    }
    await page.screenshot({
      path: path.join(out, "assertions.png"),
      animations: "disabled",
    });
    await context.close();
  } finally {
    await browser.close();
  }
  console.log(
    "Public documentation screenshots generated from real verified sample report",
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
