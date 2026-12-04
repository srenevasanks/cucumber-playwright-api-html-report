const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { run } = require("../scripts/run.cjs"),
  { read } = require("./check.cjs");
async function main() {
  const root = path.resolve(__dirname, ".."),
    directory = path.join(root, "reports");
  fs.mkdirSync(directory, { recursive: true });
  let final;
  const { loadConfiguration } = await import("@cucumber/cucumber/api");
  const config = await loadConfiguration({}, { cwd: root });
  assert.deepEqual(
    config.useConfiguration.format.filter((f) => f.includes("formatter.js")),
    ["./dist/formatter.js"],
  );
  const archive = path.join(root, "report-history");
  fs.mkdirSync(archive, { recursive: true });
  const records = [];
  let previous;
  for (const [tags, count] of [
    ["@smoke", 1],
    ["@normal and @negative", 4],
  ]) {
    const before = new Map(
      fs
        .readdirSync(directory)
        .filter((n) => n.endsWith(".html"))
        .map((n) => [n, fs.readFileSync(path.join(directory, n), "utf8")]),
    );
    const result = await run("output-history", { tags });
    final = result.report;
    assert.equal(result.code, 0, result.log);
    assert(final);
    assert.equal(
      fs.readdirSync(directory).filter((n) => n.endsWith(".html")).length,
      1,
    );
    for (const [name, contents] of before)
      assert.equal(
        fs.readFileSync(
          fs.existsSync(path.join(directory, name))
            ? path.join(directory, name)
            : path.join(archive, name),
          "utf8",
        ),
        contents,
      );
    const model = read(final);
    assert.equal(model.scenarios.length, count);
    const messages = fs
      .readFileSync(path.join(result.artifacts, "messages.ndjson"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    const cases = new Map(
      messages
        .filter((e) => e.testCase)
        .map((e) => [e.testCase.id, e.testCase]),
    );
    const selected = [
      ...new Set(
        messages
          .filter((e) => e.testCaseStarted)
          .map((e) => cases.get(e.testCaseStarted.testCaseId).pickleId),
      ),
    ].sort();
    assert.deepEqual(model.scenarios.map((s) => s.id).sort(), selected);
    for (const scenario of model.scenarios)
      for (const attempt of scenario.attempts) {
        const tc = cases.get(
          messages.find((e) => e.testCaseStarted?.id === attempt.id)
            .testCaseStarted.testCaseId,
        );
        assert.deepEqual(
          attempt.steps.map((s) => s.id),
          tc.testSteps.map((s) => s.id),
        );
      }
    if (previous)
      assert(
        model.scenarios.every((s) => !previous.includes(s.name)),
        "Previous selection leaked into latest report",
      );
    previous = model.scenarios.map((s) => s.name);
    records.push({
      tags,
      scenarios: model.scenarios.length,
      calls: model.summary.calls,
      selectedPickleIds: selected,
      final,
    });
  }
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
    });
    await context.setOffline(true);
    const page = await context.newPage(),
      errors = [],
      network = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!/^(file:|data:)/.test(r.url())) network.push(r.url());
    });
    await page.goto(require("node:url").pathToFileURL(final).href);
    await page.locator("#scenariosNav").click();
    assert.equal(await page.locator(".scenario-card").count(), 4);
    const scenario = page.locator(".scenario-card").first();
    await scenario.locator(".scenario-summary").click();
    await scenario.locator(".scenario-content").waitFor({ state: "visible" });
    await scenario
      .locator(".attempt-details,.execution-step")
      .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
    await scenario.locator(".step-requests .call-link").first().click();
    await page.locator("#details").waitFor({ state: "visible" });
    await page.locator("#requestTab").click();
    await page.locator("#responseTab").click();
    await page.locator("#assertionsTab").click();
    await page.keyboard.press("Escape");
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
  } finally {
    await browser.close();
  }
  const evidence = path.resolve(
    root,
    "../../work/cucumber-testing/output-checks.json",
  );
  fs.writeFileSync(
    evidence,
    JSON.stringify(
      {
        records,
        historicalFiles: fs.readdirSync(path.dirname(final)),
        offlineBrowser: "passed",
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify(records, null, 2));
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
