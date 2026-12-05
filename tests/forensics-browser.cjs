const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const fixtures = require("./forensics-fixture.cjs");
(async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const result = {
    status: "PASSED",
    formats: [],
    binaryDownloads: [],
    requestDownloads: [],
    powerShellCopy: false,
    offline: true,
    retryComparison: false,
    timeline: false,
    endpoints: false,
  };
  try {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
      permissions: ["clipboard-read", "clipboard-write"],
      acceptDownloads: true,
    });
    await context.setOffline(true);
    const page = await context.newPage(),
      errors = [],
      external = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!/^(file:|data:|blob:)/.test(r.url())) external.push(r.url());
    });
    const file = path.resolve(process.argv[2]);
    await page.goto(pathToFileURL(file).href);
    const data = await page.evaluate(() =>
      JSON.parse(document.querySelector("#report-data").textContent),
    );
    const all = data.scenarios.flatMap((s) =>
      s.attempts.flatMap((a) => a.calls),
    );
    assert(data.forensics);
    assert(all.length > 100);
    assert.equal(data.scenarios[0].attempts.length, 3);
    await page.screenshot({
      path: path.join(path.dirname(file), "forensics-dashboard.png"),
    });
    const timeline = page.locator("#executionTimeline");
    await timeline.locator(":scope > summary").click();
    const search = timeline.getByRole("searchbox", {
      name: "Search execution timeline",
    });
    const open = async (c) => {
      await search.fill(c.id);
      await timeline
        .getByRole("button", { name: "Open request", exact: true })
        .first()
        .click();
      await page.locator("#details").waitFor({ state: "visible" });
    };
    for (const [name, type, expected, status = 200] of fixtures.cases) {
      const c = all.find(
        (c) => new URL(c.url).pathname === "/evidence/" + name,
      );
      assert(c, "missing " + name);
      await open(c);
      await page.locator("#responseTab").click();
      const panel = page.locator("#responsePanel");
      const content = await panel.innerText();
      assert(content.includes(String(status)), name + " status");
      if (["pdf", "png", "zip", "binary"].includes(name)) {
        const downloadPromise = page.waitForEvent("download");
        await panel
          .getByRole("link", {
            name: "Download response-body.bin",
            exact: true,
          })
          .click();
        const download = await downloadPromise;
        const bytes = fs.readFileSync(await download.path());
        assert.equal(
          bytes.toString("hex"),
          expected.toString("hex"),
          name + " exact downloaded bytes",
        );
        assert.equal(await page.locator("iframe,object,embed").count(), 0);
        result.binaryDownloads.push({
          format: name,
          bytes: bytes.length,
          exact: true,
        });
      } else if (expected.length) {
        assert(
          content.includes("Raw captured content (sanitized)"),
          name + " raw disclosure",
        );
        if (name === "large") {
          assert(content.includes("item-511"));
          assert(content.includes("L".repeat(90000)));
        }
        if (name === "html")
          assert(
            content.includes("<script>globalThis.FORENSIC_XSS=1</script>"),
          );
        if (name === "svg") assert(content.includes("onload="));
        if (name === "latin1") assert(content.includes("café"));
        if (name === "utf16") assert(content.includes("value=7 ☃"));
        const raw = panel.getByText("Raw captured content (sanitized)", {
          exact: true,
        });
        await raw.click();
        assert(
          await panel
            .getByRole("button", { name: "Copy Raw content", exact: true })
            .isVisible(),
        );
      }
      assert.equal(
        await page.evaluate(() => globalThis.FORENSIC_XSS),
        undefined,
      );
      result.formats.push({ name, accessible: true, status });
      await page.keyboard.press("Escape");
    }
    for (const encoding of ["binary", "multipart"]) {
      const c = all.find((c) => c.request.encoding === encoding);
      assert(c, "missing request " + encoding);
      await open(c);
      const panel = page.locator("#requestPanel");
      if (encoding === "multipart")
        await panel
          .locator("details")
          .filter({
            has: page
              .locator("summary")
              .filter({ hasText: "upload · fixture.zip" }),
          })
          .locator("summary")
          .first()
          .click();
      const pending = page.waitForEvent("download");
      await panel
        .getByRole("link", {
          name:
            encoding === "binary"
              ? "Download request-body.bin"
              : "Download fixture.zip",
          exact: true,
        })
        .click();
      const bytes = fs.readFileSync(await (await pending).path());
      const expected =
        encoding === "binary" ? Buffer.from([0, 1, 2, 255]) : fixtures.zip();
      assert.equal(bytes.toString("hex"), expected.toString("hex"));
      result.requestDownloads.push({
        encoding,
        bytes: bytes.length,
        exact: true,
      });
      await panel
        .getByRole("combobox", { name: "cURL shell" })
        .selectOption("powershell");
      await panel
        .getByRole("button", { name: "Copy as cURL", exact: true })
        .click();
      assert(
        (await page.evaluate(() => navigator.clipboard.readText())).startsWith(
          "curl.exe ",
        ),
      );
      result.powerShellCopy = true;
      await page.keyboard.press("Escape");
    }
    const failures = data.forensics.timeline.filter(
      (e) => e.failure && e.at !== null,
    );
    assert(failures.length > 0);
    assert.equal(data.forensics.firstFailures[0], failures[0].id);
    await search.fill("");
    await timeline
      .getByRole("combobox", { name: "Timeline outcome" })
      .selectOption("failures");
    assert((await timeline.innerText()).includes("SDK request error"));
    await page.screenshot({
      path: path.join(path.dirname(file), "timeline.png"),
    });
    result.timeline = true;
    await timeline.locator(":scope > summary").click();
    const stats = page.locator("#endpointStatistics");
    await stats.locator("summary").click();
    const stat = stats.locator("tr").filter({ hasText: "/evidence/large" });
    await stat.waitFor();
    assert.equal(await stat.count(), 1);
    await stat.getByRole("button", { name: "Open slowest request" }).click();
    assert(
      (await page.locator("#requestPanel").innerText()).includes(
        "/evidence/large",
      ),
    );
    await page.keyboard.press("Escape");
    result.endpoints = true;
    await page.locator("#failedNav").click();
    const feature = page.locator(".feature-group").first();
    await feature.locator(":scope > summary").click();
    const scenario = page.locator(".scenario-card").first();
    await scenario.locator("summary").first().click();
    await scenario.locator(".scenario-content").waitFor();
    const failedCall = data.scenarios[0].attempts[0].calls.find(
      (c) => new URL(c.url).pathname === "/evidence/retry-value",
    );
    const failedLink = scenario.locator(
      `.call-link[data-call-id=${JSON.stringify(failedCall.id)}]`,
    );
    await scenario
      .getByRole("combobox", { name: "Scenario attempt" })
      .selectOption(data.scenarios[0].attempts[0].id);
    await scenario
      .locator(".attempt-details")
      .first()
      .evaluate((n) => (n.open = true));
    await scenario
      .locator(".execution-step")
      .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
    await failedLink.scrollIntoViewIfNeeded();
    await failedLink.focus();
    await page.screenshot({
      path: path.join(path.dirname(file), "failed.png"),
    });
    const comparison = scenario.locator("[data-retry-comparison]");
    await comparison.locator("summary").first().click();
    const row = comparison
      .locator("details")
      .filter({
        has: page
          .locator("summary")
          .filter({ hasText: "/evidence/retry-value" }),
      })
      .first();
    await row.locator("summary").first().click();
    const differences = row.getByText(
      "Request, response and linked assertion differences",
      { exact: true },
    );
    await differences.click();
    await row
      .locator("pre")
      .filter({ hasText: '"expected": 7' })
      .first()
      .waitFor();
    const text = await row.innerText();
    assert(text.includes('"expected": 7'));
    assert(text.includes('"actual": 999'));
    await page.screenshot({
      path: path.join(path.dirname(file), "retry-comparison.png"),
    });
    await row.getByRole("button", { name: /Earlier.*HTTP 200/ }).click();
    await page.locator("#responseTab").click();
    assert(
      (await page.locator("#responsePanel").innerText()).includes('"value": 7'),
    );
    await page.screenshot({
      path: path.join(path.dirname(file), "response-details.png"),
    });
    await page.locator("#assertionsTab").click();
    const assertions = await page.locator("#assertionsPanel").innerText();
    assert(
      assertions.includes("999") &&
        assertions.includes("7") &&
        assertions.includes("FAIL"),
    );
    await page.screenshot({
      path: path.join(path.dirname(file), "request-details.png"),
    });
    await page.keyboard.press("Escape");
    result.retryComparison = true;
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    result.errors = errors;
    result.externalRequests = external;
    fs.writeFileSync(
      path.join(path.dirname(file), "forensics-browser.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(
      JSON.stringify({
        status: result.status,
        formats: result.formats.length,
        binaryDownloads: result.binaryDownloads.length,
        timeline: result.timeline,
        retryComparison: result.retryComparison,
        endpoints: result.endpoints,
        offline: true,
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
