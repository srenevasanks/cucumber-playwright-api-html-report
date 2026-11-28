const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { pathToFileURL } = require("node:url");
(async () => {
  const { chromium } = await import("playwright"),
    { read } = require("./check.cjs");
  const report = path.resolve("reports", fs.readdirSync("reports")[0]),
    m = read(report),
    out = path.resolve("../../work/cucumber-testing/final-20261125");
  fs.mkdirSync(out, { recursive: true });
  const server = require("node:http").createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(fs.readFileSync(report));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const result = [];
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const origin of ["file", "http"]) {
      const ctx = await browser.newContext({
        viewport: { width: 1600, height: 1100 },
        permissions: ["clipboard-read", "clipboard-write"],
      });
      if (origin === "file") await ctx.setOffline(true);
      const p = await ctx.newPage();
      const network = [];
      p.on("request", (r) => network.push(r.url()));
      await p.goto(
        origin === "file"
          ? pathToFileURL(report).href
          : "http://127.0.0.1:" + server.address().port + "/report.html",
      );
      await p.bringToFront();
      await p.locator("#scenariosNav").click();
      assert.equal(
        await p.locator(".scenario-summary:visible").count(),
        m.scenarios.length,
      );
      assert.equal(await p.locator(".feature-group").count(), 0);
      await p.screenshot({ path: path.join(out, "scenarios.png") });
      const s = m.scenarios.find((s) =>
          s.attempts.some((a) =>
            a.calls.some((c) => c.method === "POST" && c.request.body.value),
          ),
        ),
        a = s.attempts.find((a) =>
          a.calls.some((c) => c.method === "POST" && c.request.body.value),
        ),
        c = a.calls.find((c) => c.method === "POST" && c.request.body.value),
        card = p.locator('[data-scenario-id="' + s.id + '"]');
      await card.locator(".scenario-summary").click();
      if (s.attempts.length > 1)
        await card
          .getByLabel("Scenario attempt", { exact: true })
          .selectOption(a.id);
      await card
        .locator(".attempt-details")
        .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
      await card
        .locator(".execution-step")
        .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
      await card.locator('[data-call-id="' + c.id + '"]').click();
      await p.locator("#requestTab").click();
      assert.equal(
        await p.locator("#requestPanel > pre").first().innerText(),
        c.name || c.method + " " + new URL(c.url).pathname,
      );
      await p.screenshot({ path: path.join(out, "request.png") });
      await p.evaluate(() => {
        window.savedClipboard = navigator.clipboard;
        window.savedExec = document.execCommand.bind(document);
      });

      for (const mode of [
        "native",
        "unavailable-success",
        "denied-success",
        "denied-false",
        "unavailable-throw",
      ]) {
        await p.evaluate((mode) => {
          Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value:
              mode === "native"
                ? window.savedClipboard
                : mode.startsWith("denied")
                  ? {
                      writeText: async () => {
                        throw Error("Permission denied");
                      },
                    }
                  : undefined,
          });
          document.execCommand = mode.endsWith("false")
            ? () => false
            : mode.endsWith("throw")
              ? () => {
                  throw Error("Copy failed");
                }
              : window.savedExec;
        }, mode);
        for (const [tab, label] of [
          ["requestTab", "Copy as cURL"],
          ["requestTab", "Copy Headers"],
          ["requestTab", "Copy Body"],
          ["responseTab", "Copy Headers"],
          ["responseTab", "Copy Body"],
        ]) {
          await p.locator("#" + tab).click();
          const button =
            label === "Copy as cURL"
              ? p.locator("#copyCurl")
              : p.getByRole("button", { name: label, exact: true });
          assert.equal(await button.count(), 1);
          const expected =
            label === "Copy as cURL"
              ? (await import("../dist/curl.js")).buildCurl(c).command
              : await button.locator("..").locator("pre").innerText();
          assert(expected.length);
          await button.click();
          const success = !/(false|throw)$/.test(mode);
          await p.waitForFunction(
            ({ label, success }) => {
              const b =
                label === "Copy as cURL"
                  ? document.querySelector("#copyCurl")
                  : [...document.querySelectorAll("#details button")].find(
                      (n) =>
                        n.getAttribute("aria-label") === label &&
                        n.offsetParent,
                    );
              return (
                b?.dataset.copyResult === (success ? "success" : "failure")
              );
            },
            { label, success },
          );
          assert.equal(
            (await button.innerText()).trim(),
            success ? "Copied" : "Copy failed",
          );
          if (success) {
            const text = await p.evaluate(() =>
              window.savedClipboard.readText(),
            );
            assert.equal(
              text.replaceAll("\r\n", "\n"),
              expected.replaceAll("\r\n", "\n"),
            );
            assert(!text.includes("SYNTHETIC_"));
          }
          result.push({
            origin,
            mode,
            tab,
            label,
            result: success ? "success" : "failure",
          });
        }
      }
      await p.locator("#requestTab").click();
      await p.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: window.savedClipboard,
        });
        document.execCommand = window.savedExec;
      });
      await p.locator("#copyCurl").click();
      await p.waitForFunction(
        () =>
          document.querySelector("#copyCurl").dataset.copyResult === "success",
      );
      await p.waitForTimeout(900);
      await p.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: async () => {
              throw Error("Permission denied");
            },
          },
        });
        document.execCommand = () => false;
      });
      await p.locator("#copyCurl").click();
      await p.waitForFunction(
        () =>
          document.querySelector("#copyCurl").dataset.copyResult === "failure",
      );
      await p.waitForTimeout(700);
      assert.equal(
        (await p.locator("#copyCurl").innerText()).trim(),
        "Copy failed",
      );
      result.push({
        origin,
        mode: "latest-copy-timer",
        label: "Copy as cURL",
        result: "newer failure preserved beyond earlier reset deadline",
      });
      await p.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: window.savedClipboard,
        });
        document.execCommand = window.savedExec;
      });
      await p.keyboard.press("Escape");
      await p.locator("#reset").click();
      const argumentScenario = m.scenarios.find((s) =>
        s.attempts.some((a) =>
          a.steps.some(
            (st) => st.argument || st.attachments.some((t) => t.text),
          ),
        ),
      );
      if (argumentScenario) {
        const argCard = p.locator(
          '[data-scenario-id="' + argumentScenario.id + '"]',
        );
        if (!(await argCard.evaluate((n) => n.open)))
          await argCard.locator(".scenario-summary").click();
        await argCard.locator(".scenario-content").waitFor();
        await argCard
          .locator(".attempt-details,.execution-step")
          .evaluateAll((ns) => ns.forEach((n) => (n.open = true)));
        const retained = argCard.locator("button.copy").first();
        assert.equal(await retained.count(), 1);
        const expected = await retained.evaluate(
          (n) => n.parentElement.nextElementSibling.textContent,
        );
        assert(expected.length);
        for (const mode of [
          "native",
          "unavailable-success",
          "denied-success",
          "denied-false",
          "unavailable-throw",
        ]) {
          await p.evaluate((mode) => {
            Object.defineProperty(navigator, "clipboard", {
              configurable: true,
              value:
                mode === "native"
                  ? window.savedClipboard
                  : mode.startsWith("denied")
                    ? {
                        writeText: async () => {
                          throw Error("Permission denied");
                        },
                      }
                    : undefined,
            });
            document.execCommand = mode.endsWith("false")
              ? () => false
              : mode.endsWith("throw")
                ? () => {
                    throw Error("Copy failed");
                  }
                : window.savedExec;
          }, mode);
          await retained.click();
          const success = !/(false|throw)$/.test(mode);
          await p.waitForFunction(
            (success) =>
              document.querySelector(
                'button.copy[data-copy-result="' +
                  (success ? "success" : "failure") +
                  '"]',
              ),
            success,
          );
          assert.equal(
            (await retained.innerText()).trim(),
            success ? "Copied" : "Copy failed",
          );
          assert(await p.locator("#copyFeedback").isVisible());
          if (success)
            assert.equal(
              (
                await p.evaluate(() => window.savedClipboard.readText())
              ).replaceAll("\r\n", "\n"),
              expected.replaceAll("\r\n", "\n"),
            );
          result.push({
            origin,
            mode,
            label: await retained.getAttribute("aria-label"),
            result: success ? "success" : "failure",
          });
        }
      } else
        throw Error(
          "Expected retained Copy fixture in comprehensive execution",
        );
      assert(
        network.every(
          (url) =>
            url ===
            (origin === "file"
              ? pathToFileURL(report).href
              : "http://127.0.0.1:" + server.address().port + "/report.html"),
        ),
        JSON.stringify(network),
      );
      await ctx.close();
    }
    fs.writeFileSync(
      path.join(out, "clipboard.json"),
      JSON.stringify(
        {
          report,
          platformLineEndings:
            "Windows CRLF normalized to LF for content comparison",
          noAPIRequestsOnCopy: true,
          checks: result,
        },
        null,
        2,
      ),
    );
    console.log(
      "Clipboard matrix passed: " +
        result.length +
        " file and HTTP controls, exact sanitized values, native and fallback success/failure",
    );
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
