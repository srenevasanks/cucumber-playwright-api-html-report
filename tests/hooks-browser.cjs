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
    await page.goto(pathToFileURL(path.resolve(process.argv[2])).href);
    const selected = await page.evaluate(() => {
      const d = JSON.parse(document.querySelector("#report-data").textContent);
      const h = d.runHooks.find((h) =>
        h.calls.some((c) => h.assertions.some((a) => a.callId === c.id)),
      );
      return {
        id: h.id,
        call: h.calls.find((c) => h.assertions.some((a) => a.callId === c.id))
          .id,
      };
    });
    await page.getByText("Run-scoped hooks", { exact: true }).click();
    const hook = page.locator(
      `#runHooks .execution-step[data-step-id=${JSON.stringify(selected.id)}]`,
    );
    await hook.locator("summary").click();
    const link = hook.locator(
      `.call-link[data-call-id=${JSON.stringify(selected.call)}]`,
    );
    await link.scrollIntoViewIfNeeded();
    await link.focus();
    const y = await page.evaluate(() => scrollY);
    await link.click();
    await page.locator("#details").waitFor({ state: "visible" });
    await page.locator("#responseTab").click();
    assert(
      (await page.locator("#responsePanel").innerText()).includes('"value": 7'),
    );
    await page.locator("#assertionsTab").click();
    const assertions = await page.locator("#assertionsPanel").innerText();
    assert(assertions.includes("PASS") && assertions.includes("200"));
    await page.locator("#requestTab").click();
    await page.locator("#copyCurl").click();
    const curl = await page.evaluate(() => navigator.clipboard.readText());
    assert(curl.startsWith("curl "));
    assert(!curl.includes("hook-client-secret"));
    await page.keyboard.press("Escape");
    assert(!(await page.locator("#details").isVisible()));
    assert(await link.evaluate((n) => n === document.activeElement));
    assert(Math.abs((await page.evaluate(() => scrollY)) - y) <= 1);
    await page.locator("#failedNav").click();
    await page
      .locator(".run-failure .execution-step")
      .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
    const failureLink = page.locator(".run-failure .call-link").first();
    if (await failureLink.count()) {
      await failureLink.click();
      await page.locator("#details").waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
    }
    const scoped = await page.evaluate(() => {
      const d = JSON.parse(document.querySelector("#report-data").textContent);
      for (const s of d.scenarios)
        for (const a of s.attempts)
          for (const h of a.steps
            .filter((st) => st.kind === "hook")
            .sort(
              (a, b) =>
                Number(b.phase.includes("BEFORE_STEP")) -
                Number(a.phase.includes("BEFORE_STEP")),
            )) {
            const call = h.calls.find(
              (c) =>
                c.response.status === 200 &&
                h.assertions.some((v) => v.callId === c.id),
            );
            if (call)
              return {
                scenario: s.id,
                attempt: a.id,
                hook: h.id,
                text: h.text,
                call: call.id,
              };
          }
      return null;
    });
    if (scoped) {
      await page.locator("#scenariosNav").click();
      await page
        .locator(".feature-group")
        .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
      const scenario = page.locator(
        `.scenario-card[data-scenario-id=${JSON.stringify(scoped.scenario)}]`,
      );
      await scenario.locator(".scenario-summary").click();
      await scenario.locator(".scenario-content").waitFor();
      const attempt = scenario.locator(".attempt-select select");
      if ((await attempt.inputValue()) !== scoped.attempt)
        await attempt.selectOption(scoped.attempt);
      assert.equal(await attempt.inputValue(), scoped.attempt);
      await scenario
        .locator(".attempt-details,.execution-step")
        .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
      const call = scenario.locator(
        `.call-link[data-call-id=${JSON.stringify(scoped.call)}]`,
      );
      assert(
        (
          await call.evaluate((n) => n.closest(".execution-step").textContent)
        ).includes(scoped.text),
      );
      await call.scrollIntoViewIfNeeded();
      await call.focus();
      const scroll = await page.evaluate(() => scrollY);
      await call.click();
      await page.locator("#details").waitFor({ state: "visible" });
      await page.locator("#responseTab").click();
      assert(
        (await page.locator("#responsePanel").innerText()).includes(
          '"value": 7',
        ),
      );
      await page.locator("#assertionsTab").click();
      assert(
        (await page.locator("#assertionsPanel").innerText()).includes("PASS"),
      );
      await page.keyboard.press("Escape");
      assert(await call.evaluate((n) => n === document.activeElement));
      assert(Math.abs((await page.evaluate(() => scrollY)) - scroll) <= 1);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(
      "Offline global/worker and available scenario/step hook requests, response, real assertions, sanitized cURL, Failed access, Escape/focus/scroll: PASSED",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
