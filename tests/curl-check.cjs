const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict"),
  { execFile } = require("node:child_process");
const out = path.resolve("../../work/cucumber-testing/jmeter-review");
fs.mkdirSync(out, { recursive: true });
async function main() {
  const { createCapture } = await import("../dist/capture.js"),
    { buildCurl } = await import("../dist/curl.js"),
    { request } = await import("playwright");
  const importer = require(
    path.resolve(
      "../../work/cucumber-testing/curl-import-check/node_modules/curl-to-postmanv2",
    ),
  );
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    if (req.url.startsWith("/redirect")) {
      res.writeHead(302, { location: "/arrived" });
      res.end();
      return;
    }
    if (req.url.startsWith("/transport")) {
      req.socket.destroy();
      return;
    }
    if (req.url === "/missing") res.statusCode = 404;
    if (req.url === "/unavailable") res.statusCode = 503;
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body,
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
  const captured = [];
  const recorder = createCapture({
    attach: (text) => captured.push(JSON.parse(text)),
    options: {
      safeBodyKeys: ["name", "value"],
      safeHeaderNames: ["x-mode"],
      secretValues: ["PRIVATE_SECRET"],
      textBodies: true,
    },
  });
  const api = await recorder.newContext(request, {
    baseURL: base,
    extraHTTPHeaders: {
      Authorization: "Bearer PRIVATE_SECRET",
      "X-Mode": "context's value",
    },
  });
  const checks = [];
  try {
    const tasks = [
      [
        "GET",
        () =>
          api.get("/value?existing=PRIVATE_SECRET", {
            params: { q: "PRIVATE_SECRET", page: 2 },
          }),
      ],
      [
        "POST",
        () =>
          api.post("/auth", {
            data: { name: "O'Brian", value: 7, password: "PRIVATE_SECRET" },
          }),
      ],
      [
        "PUT",
        () =>
          api.put("/form", {
            form: { value: "a'b", password: "PRIVATE_SECRET" },
          }),
      ],
      [
        "PATCH",
        () =>
          api.patch("/text", {
            headers: {
              "content-type": "text/plain",
              "x-mode": "override's value",
            },
            data: "text 'quoted' safely",
          }),
      ],
      ["PUT", () => api.put("/json", { data: { name: "JSON put", value: 7 } })],
      [
        "PATCH",
        () => api.patch("/json", { data: { name: "JSON patch", value: 7 } }),
      ],
      ["GET", () => api.get("/missing")],
      ["GET", () => api.get("/unavailable")],
      ["DELETE", () => api.delete("/item")],
      ["GET", () => api.get("/redirect", { maxRedirects: 0 })],
      ["GET", () => api.get("/redirect", { maxRedirects: 3 })],
      ["POST", () => api.post("/auth", { data: "" })],
    ];
    for (const [method, send] of tasks) {
      await send();
      const call = captured
        .filter((e) => e.kind === "http" && e.phase === "complete")
        .at(-1);
      assert(call.url.startsWith(base));
      if (call.request.maxRedirects === 0)
        assert.equal(call.response.status, 302);
      assert.equal(call.method, method);
      assert(!JSON.stringify(call).includes("PRIVATE_SECRET"));
      const curl = buildCurl(call);
      assert(importer.validate(curl.command).result);
      const imported = await new Promise((resolve, reject) =>
        importer.convert({ type: "string", data: curl.command }, (e, r) =>
          e ? reject(e) : resolve(r),
        ),
      );
      assert(imported.result);
      assert.equal(imported.output[0].data.method, method);
      assert.equal(imported.output[0].data.url, call.url);
      const postman = imported.output[0].data;
      for (const [name, value] of Object.entries(call.request.headers))
        if (
          ![
            "host",
            "content-length",
            "connection",
            "accept-encoding",
            "user-agent",
          ].includes(name)
        )
          assert.equal(
            postman.header.find(
              (h) => h.key.toLowerCase() === name.toLowerCase(),
            ).value,
            value,
          );
      const payloadIndex = curl.argv.indexOf("--data-raw");
      if (payloadIndex >= 0) {
        const body =
          postman.body.mode === "urlencoded"
            ? new URLSearchParams(
                postman.body.urlencoded.map((p) => [p.key, p.value]),
              ).toString()
            : (postman.body.raw ?? "");
        if (postman.body.mode === "urlencoded")
          assert.deepEqual(
            [...new URLSearchParams(body)],
            [...new URLSearchParams(curl.argv[payloadIndex + 1])],
          );
        else assert.equal(body, curl.argv[payloadIndex + 1]);
      }
      const replay = await new Promise((resolve, reject) =>
        execFile(
          "curl.exe",
          [
            ...curl.argv,
            "--silent",
            "--show-error",
            "--max-time",
            "5",
            "--write-out",
            "\n%{http_code}",
          ],
          { encoding: "utf8" },
          (e, stdout) => {
            if (e) reject(e);
            else {
              const lines = stdout.trimEnd().split("\n");
              const status = Number(lines.pop());
              resolve(
                status === 302
                  ? { status }
                  : { ...JSON.parse(lines.join("\n")), status },
              );
            }
          },
        ),
      );
      if (call.request.maxRedirects === 0) {
        assert(!curl.argv.includes("--location"));
        checks.push({
          method,
          command: curl.command,
          syntax: "importer-library parsed; application NOT TESTED",
          replay: "302 retained; redirects disabled",
          warning: curl.warnings,
        });
        continue;
      }
      assert.equal(replay.status, call.response.status);
      assert.equal(replay.method, method);
      const expectedURL =
        call.url.endsWith("/redirect") && call.request.maxRedirects > 0
          ? base + "/arrived"
          : call.url;
      assert.equal(base + replay.url, expectedURL);
      for (const [key, value] of Object.entries(call.request.headers))
        if (
          ![
            "content-length",
            "host",
            "connection",
            "user-agent",
            "accept-encoding",
          ].includes(key)
        )
          assert.equal(replay.headers[key], value);
      const dataIndex = curl.argv.indexOf("--data-raw");
      if (dataIndex >= 0) assert.equal(replay.body, curl.argv[dataIndex + 1]);
      checks.push({
        method,
        command: curl.command,
        syntax: "importer-library parsed; application NOT TESTED",
        replay: "method, URL, headers and payload matched",
        warning: curl.warnings,
      });
    }
    const cleanRecorder = createCapture({
      attach: (text) => captured.push(JSON.parse(text)),
    });
    const clean = await cleanRecorder.newContext(request, { baseURL: base });
    await clean.get("/public");
    const publicCall = captured.filter((e) => e.phase === "complete").at(-1);
    const publicCurl = buildCurl(publicCall);
    assert(!publicCurl.warnings.some((w) => w.includes("Replace")));
    assert.equal(publicCall.request.encoding, "none");
    assert.equal(publicCall.request.body.state, "empty");

    const partial = structuredClone(publicCall);
    partial.request.encoding = "json";
    partial.request.bodyPresent = true;
    partial.request.body = { state: "unavailable" };
    partial.request.headers = "Unavailable";
    delete partial.request.maxRedirects;
    const partialCurl = buildCurl(partial);
    assert(
      partialCurl.warnings.some((w) => w.includes("payload was not captured")),
    );
    assert(
      partialCurl.warnings.some((w) => w.includes("headers were not captured")),
    );
    assert(!partialCurl.argv.includes("--location"));
    assert(!partialCurl.argv.includes("--data"));
    await assert.rejects(() =>
      clean.get("/transport").catch((e) => {
        throw e;
      }),
    );
    const transport = captured.filter((e) => e.phase === "complete").at(-1),
      transportCurl = buildCurl(transport);
    assert.equal(transport.response.status, null);
    assert(importer.validate(transportCurl.command).result);
    await new Promise((resolve, reject) =>
      execFile(
        "curl.exe",
        [...transportCurl.argv, "--silent", "--show-error", "--max-time", "5"],
        (e) =>
          e
            ? resolve()
            : reject(Error("Transport replay unexpectedly succeeded")),
      ),
    );
    checks.push({
      method: "GET",
      command: transportCurl.command,
      replay: "transport failure retained; no HTTP status",
      syntax: "parsed",
      warning: transportCurl.warnings,
    });
    const namedRecorder = createCapture({
      attach: (text) => captured.push(JSON.parse(text)),
    });
    await namedRecorder.capture(
      { name: "Public health check", method: "GET", url: base + "/health" },
      () => api.get("/health"),
    );
    assert.equal(
      captured.filter((e) => e.phase === "complete").at(-1).name,
      "Public health check",
    );
    const raw = await request.newContext({ baseURL: base });
    const unknown = createCapture({
      attach: (text) => captured.push(JSON.parse(text)),
    });
    await unknown.instrument(raw).get("/unknown");
    const incomplete = buildCurl(
      captured.filter((e) => e.phase === "complete").at(-1),
    );
    assert.equal(incomplete.command, "");
    assert(incomplete.warnings[0].includes("baseURL"));
    await raw.dispose();
    await clean.dispose();
    fs.writeFileSync(
      path.join(out, "curl-checks.json"),
      JSON.stringify(
        {
          officialImporter: "curl-to-postmanv2@1.8.7 (Postman)",
          checks,
          unavailablePayload: partialCurl.warnings,
          publicGET: { noFalseRedactionWarning: true, emptyBody: true },
          applicationImport: "NOT TESTED — prohibited for final validation",
          missingBaseURL: "disabled copy; never inferred from a response",
        },
        null,
        2,
      ),
    );
    console.log(
      "cURL local reconstruction and importer-library syntax checks passed; desktop application import NOT TESTED.",
    );
  } finally {
    await api.dispose();
    await new Promise((r) => server.close(r));
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
