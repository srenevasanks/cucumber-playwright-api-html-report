const fs = require("fs"),
  path = require("path"),
  assert = require("assert/strict"),
  crypto = require("crypto");
(async () => {
  const project = path.resolve("../independent-cucumber-api-consumer-20261124"),
    out = path.resolve("../../work/cucumber-testing/final-20261125"),
    before = JSON.parse(
      fs.readFileSync(
        "../../work/cucumber-testing/final-20261124/consumer/feature-step-hashes-before.json",
      ),
    );
  for (const [f, h] of Object.entries(before))
    assert.equal(
      crypto
        .createHash("sha256")
        .update(fs.readFileSync(path.join(project, f)))
        .digest("hex"),
      h,
      f,
    );
  const installed = path.join(
      project,
      "node_modules/cucumber-playwright-api-html-report",
    ),
    manifest = JSON.parse(
      fs.readFileSync("../../work/cucumber-testing/validation/pack.json"),
    )[0];
  assert(!fs.lstatSync(installed).isSymbolicLink());
  for (const f of manifest.files)
    assert(
      fs
        .readFileSync(f.path)
        .equals(fs.readFileSync(path.join(installed, f.path))),
      f.path,
    );
  const { execute } = require(path.join(project, "scripts/validate.cjs"));
  const runs = [];
  for (const [stage, tag, count, calls, exit] of [
    ["final-integrated-smoke", "@smoke", 2, 2, 0],
    ["final-integrated-regression", "@regression", 10, 10, 1],
  ]) {
    const r = await execute(stage, tag);
    assert.equal(r.scenarios, count);
    assert.equal(r.calls, calls);
    assert.equal(r.exit, exit);
    runs.push(r);
  }
  const { chromium } = await import("playwright"),
    { pathToFileURL } = require("url"),
    b = await chromium.launch({ channel: "chrome" });
  const context = await b.newContext();
  await context.setOffline(true);
  const p = await context.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  let examined = 0;
  try {
    const r = runs.at(-1);
    await p.goto(pathToFileURL(r.report).href);
    await p.locator("#scenariosNav").click();
    assert.equal(await p.locator(".scenario-summary:visible").count(), 10);
    for (const s of r.model.scenarios) {
      const card = p.locator('[data-scenario-id="' + s.id + '"]');
      await card.locator(".scenario-summary").click();
      await card.locator(".scenario-content").waitFor();
      await card
        .locator(".execution-step")
        .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
      assert(
        (await card.innerText()).includes(
          s.attempts[0].steps.find((st) => st.status === "FAILED").error,
        ),
      );
      assert.equal(await card.locator(".call-link").count(), 1);
      await card.locator(".call-link").click();
      await p.locator("#requestTab").click();
      if (s.name.startsWith("Explicit"))
        assert.equal(
          await p.locator("#requestPanel > pre").first().innerText(),
          "Read customer explicitly",
        );
      await p.locator("#assertionsTab").click();
      assert.equal(
        await p.locator(".assertion-table tbody tr").count(),
        s.name.startsWith("Explicit") ? 1 : 0,
      );
      if (s.name.startsWith("Explicit")) {
        const text = await p.locator(".assertion-table").innerText();
        assert(text.includes("999"));
        assert(text.includes("7"));
      }
      await p.keyboard.press("Escape");
      examined++;
    }
    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
  const record = {
    status: "PASSED",
    project,
    installedByteMatch: true,
    unchangedFeaturesAndSteps: true,
    offlineBrowserScenarios: examined,
    nativeAssertions:
      "9 ordinary failures retain native Cucumber error at actual step; no fabricated structured assertion rows",
    explicitAssertions:
      "1 explicit response association with expected 999 and actual 7",
    formatterOnlyBaseline: JSON.parse(
      fs.readFileSync(
        "../../work/cucumber-testing/final-20261124/consumer/validation.json",
      ),
    ).runs[0],
    runs: runs.map(({ model, ...rest }) => rest),
    minimumIntegration:
      "Formatter config for scenario results; one World/API fixture wrapping the public APIRequestContext with createCapture attached to World for HTTP evidence",
  };
  fs.writeFileSync(
    path.join(out, "consumer-validation.json"),
    JSON.stringify(record, null, 2),
  );
  console.log(JSON.stringify(record, null, 2));
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
