const fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
(async () => {
  fs.mkdirSync("../../work/cucumber-testing/visual-review", {
    recursive: true,
  });
  const { chromium } = await import("playwright");
  const b = await chromium.launch({ channel: "chrome", headless: false });
  const c = await b.newContext({ viewport: { width: 1920, height: 1260 } });
  await c.setOffline(true);
  const page = await c.newPage();
  await page.goto(
    pathToFileURL(path.resolve("../../work/cucumber/comparison.html")).href,
  );
  const ref = page.frameLocator("#f0"),
    old = page.frameLocator("#f1"),
    own = page.frameLocator("#f2"),
    official = page.frameLocator("#f3");
  await own.locator("#percent").waitFor({ state: "visible" });
  await official.locator("body").waitFor();
  await page.screenshot({
    path: "../../work/cucumber-testing/visual-review/comparison-dashboard.png",
    animations: "disabled",
  });
  console.log(
    "Official controls:",
    await official.getByRole("button").allTextContents(),
  );
  console.log(
    "Official text:",
    (await official.locator("body").innerText()).slice(0, 2200),
  );
  await ref.getByRole("button", { name: "Failed", exact: true }).click();
  await old.locator("#failed").click();
  await old.locator("#search").fill("Investigate workflow");
  await own.locator("#failedNav").click();
  await own.locator("#search").fill("Investigate workflow");
  await own.locator(".scenario-summary").click();
  await own.locator(".scenario-content").waitFor();
  await own
    .locator("#records")
    .getByLabel("Scenario attempt")
    .selectOption({ index: 0 });
  await page.screenshot({
    path: "../../work/cucumber-testing/visual-review/comparison-failed.png",
    animations: "disabled",
  });
  await ref
    .locator(".request-row:visible")
    .filter({ hasText: "assertion failureeess" })
    .first()
    .click();
  await ref.locator("#detailsModal.show").waitFor();
  await old
    .getByRole("button", { name: /^#2 GET \/ok, HTTP 200, Retry 0/ })
    .click();
  await own
    .locator(".execution-step")
    .filter({ hasText: "the response value is 999" })
    .getByRole("button", { name: /^#4 GET \/value/ })
    .click();
  await page.screenshot({
    path: "../../work/cucumber-testing/visual-review/comparison-details.png",
    animations: "disabled",
  });
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
