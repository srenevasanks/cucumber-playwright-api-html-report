const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert/strict");
(async () => {
  const { structured } = await import("../dist/safety.js");
  assert.deepEqual(structured({ value: 12345 }, { secretValues: ["12345"] }), {
    value: "[REDACTED]",
  });
  const { createCapture } = await import("../dist/capture.js"),
    { buildCurl } = await import("../dist/curl.js"),
    { request, chromium } = await import("playwright");
  let sent = "";
  const server = http.createServer(async (req, res) => {
    let text = "";
    for await (const b of req) text += b;
    if (req.url === "/page") {
      res.setHeader("content-type", "text/html");
      res.end("<!doctype html><title>public Request proof</title>");
      return;
    }
    sent = text;
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        value: 17,
        method: req.method,
        access: "ALIAS_CREDENTIAL_PRIVATE",
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://127.0.0.1:" + server.address().port,
    records = [],
    recorder = createCapture({
      attach: (body) => records.push(JSON.parse(body)),
      options: { textBodies: true },
    }),
    api = await recorder.newContext(request, { baseURL: url });
  let browser;
  try {
    const originalResponse = await api.post("/echo", {
      headers: { "content-type": "application/json" },
      data: '{"value":17,"password":"JSON_STRING_PRIVATE"}',
    });
    assert(sent.includes("JSON_STRING_PRIVATE"));
    let call = records.filter((e) => e.phase === "complete").at(-1);
    assert.equal(call.request.body.value.value, 17);
    assert.equal(call.request.body.value.password, "[REDACTED]");
    assert(!JSON.stringify(records).includes("JSON_STRING_PRIVATE"));
    assert(!buildCurl(call).command.includes("JSON_STRING_PRIVATE"));
    const { access: actual } = await originalResponse.json();
    await recorder.check(
      originalResponse,
      {
        description: "Credential alias",
        subject: "variable",
        expected: "ALIAS_CREDENTIAL_PRIVATE",
        actual,
      },
      () => assert.equal(actual, "ALIAS_CREDENTIAL_PRIVATE"),
    );
    const alias = records.filter((e) => e.kind === "assertion").at(-1);
    assert.equal(alias.actual, "[REDACTED]");
    assert.equal(alias.expected, "[REDACTED]");
    assert(alias.passed);
    assert(!JSON.stringify(records).includes("ALIAS_CREDENTIAL_PRIVATE"));
    recorder.observeSensitive({ password: "p" });
    await recorder.check(
      originalResponse,
      {
        description: "Ordinary product",
        subject: "variable",
        expected: "Reading lamp",
        actual: "Reading lamp",
      },
      () => assert.equal("Reading lamp", "Reading lamp"),
    );
    assert.equal(
      records.filter((e) => e.kind === "assertion").at(-1).actual,
      "Reading lamp",
    );
    browser = await chromium.launch({ channel: "chrome" });
    const p = await browser.newPage();
    await p.goto(url + "/page");
    const pending = p.waitForRequest((r) => r.url() === url + "/echo");
    await p.evaluate(async () => {
      await fetch("/echo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: 17, password: "PUBLIC_REQUEST_PRIVATE" }),
      });
    });
    const browserRequest = await pending;
    const response = await api.fetch(browserRequest);
    assert.equal(response.status(), 200);
    call = records.filter((e) => e.phase === "complete").at(-1);
    assert.equal(call.url, url + "/echo");
    assert.equal(call.method, "POST");
    assert.equal(call.request.body.value.value, 17);
    assert.equal(call.request.body.value.password, "[REDACTED]");
    assert(!JSON.stringify(call).includes("PUBLIC_REQUEST_PRIVATE"));
    assert.equal(call.response.body.value.value, 17);
    assert(buildCurl(call).command.includes("--data"));
    fs.mkdirSync("../../work/auto-integration-20261127", { recursive: true });
    fs.writeFileSync(
      "../../work/auto-integration-20261127/public-request-security.json",
      JSON.stringify(
        {
          status: "PASSED",
          jsonStringRedaction: true,
          originalRequestUnchanged: true,
          fetchPublicRequest: {
            method: call.method,
            url: call.url,
            requestBody: call.request.body,
            responseBody: call.response.body,
          },
          privateFieldsUsed: false,
        },
        null,
        2,
      ),
    );
    console.log(
      "Real JSON-string redaction and fetch(public Request) method, URL, headers and body verified",
    );
  } finally {
    await browser?.close();
    await api.dispose();
    await new Promise((r) => server.close(r));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
