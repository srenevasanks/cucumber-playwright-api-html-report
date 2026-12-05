const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http"),
  { execFile } = require("node:child_process");
(async () => {
  const { body, normalizeBody, safeError } = await import("../dist/safety.js");
  const { createCapture } = await import("../dist/capture.js");
  const { buildCurl } = await import("../dist/curl.js");
  const { request } = await import("playwright");
  const form = body(
    "repeat=one&repeat=two&password=private",
    {},
    "application/x-www-form-urlencoded",
  );
  assert.equal(form.format, "text");
  assert.deepEqual(new URLSearchParams(form.raw).getAll("repeat"), [
    "one",
    "two",
  ]);
  assert.equal(new URLSearchParams(form.raw).get("password"), "[REDACTED]");
  const json = {
    text: "x".repeat(100000),
    rows: Array.from({ length: 512 }, (_, i) => ({ i })),
    nested: {},
  };
  let at = json.nested;
  for (let i = 0; i < 25; i++) {
    at.next = {};
    at = at.next;
  }
  at.value = 7;
  const full = body(Buffer.from(JSON.stringify(json)));
  assert.equal(full.value.text.length, 100000);
  assert.equal(full.value.rows.length, 512);
  assert.equal(normalizeBody(full).value.rows.length, 512);
  const small = body(Buffer.from(JSON.stringify(json)), { maxBodyBytes: 512 });
  assert(small.state.includes("configured body byte limit"));
  assert.equal(small.bytes, Buffer.byteLength(JSON.stringify(json)));
  assert.equal(small.capturedBytes, 0);
  assert.equal(
    body(Buffer.from(JSON.stringify(json)), { maxBodyBytes: 0 }).value.text
      .length,
    100000,
  );
  const collection = body(json, { maxCollectionItems: 10 });
  assert(collection.state.includes("truncated"));
  assert(collection.value.rows.at(-1).includes("502 items"));
  assert.equal(json.rows.length, 512);
  assert.equal(
    body({ literal: "[OMITTED: a real server value]" }).state,
    "captured (sanitized)",
  );
  const secret = "private-binary-secret",
    hidden = body(
      Buffer.from(secret),
      { secretValues: [secret] },
      "application/pdf",
    );
  assert(!hidden.base64);
  assert(hidden.state.includes("configured secret"));
  const forged = normalizeBody({
    format: "binary",
    base64: "@@@",
    sha256: "invented",
  });
  assert(forged.state.includes("malformed"));
  const preserved = normalizeBody({
    format: "binary",
    base64: Buffer.from([0, 255, 1]).toString("base64"),
    sha256: "invented",
    contentType: "text/html",
  });
  assert(preserved.base64);
  assert.notEqual(preserved.sha256, "invented");
  assert.equal(
    body("token=private", { redact: false }, "text/plain").value,
    "token=private",
  );
  assert(body("token=private", {}, "text/plain").value.includes("[REDACTED]"));
  assert(!safeError(new Error(secret)).includes(secret));
  const diagnosticError = safeError(
    new Error(
      "GET http://127.0.0.1:3000/value\n at C:\\Users\\Someone\\private.js\n at /home/runner/private.js",
    ),
    { errorDetails: true },
  );
  assert(diagnosticError.includes("http://127.0.0.1:3000/value"));
  assert(!diagnosticError.includes("Someone"));
  assert(!diagnosticError.includes("/home/runner"));
  for (const local of [
    "file:///C:/Users/Someone/private.js",
    "file:///home/runner/private.js",
    "file:///Users/Someone/private.js",
  ])
    assert.equal(
      safeError("at " + local, { errorDetails: true }),
      "at [LOCAL PATH]",
    );
  assert(
    !safeError(new Error("C:\\Users\\Someone\\private " + secret), {
      errorDetails: true,
      secretValues: [secret],
    }).includes(secret),
  );
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "api-forensics-replay-")),
    wire = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (b) => chunks.push(b));
    req.on("end", () => {
      wire.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        bytes: Buffer.concat(chunks),
      });
      res.setHeader("content-type", "application/json");
      res.end('{"value":7}');
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
  const entries = [],
    rec = createCapture({
      options: { textBodies: true },
      attach: (b) => entries.push(JSON.parse(b)),
    });
  const ctx = rec.instrument(await request.newContext());
  let cases = 0;
  const runCurl = (argv) =>
    new Promise((resolve, reject) =>
      execFile(
        process.platform === "win32" ? "curl.exe" : "curl",
        [...argv, "--silent", "--show-error"],
        { cwd: tmp },
        (err, out, stderr) =>
          err ? reject(Error(stderr || err.message)) : resolve(out),
      ),
    );
  try {
    for (const options of [
      {
        data: "@literal-no-file\n'quotes' $(must-remain-literal) ☃",
        headers: { "content-type": "text/plain" },
      },
      {
        data: '{ "value" : 7 }',
        headers: { "content-type": "application/json" },
      },
      { form: { one: "alpha", two: "@literal" } },
      { data: Buffer.from([0, 1, 2, 255]) },
      {
        multipart: {
          note: "@literal",
          upload: {
            name: "fixture.bin",
            mimeType: "application/octet-stream",
            buffer: Buffer.from([0, 4, 255]),
          },
        },
      },
    ]) {
      await ctx.post(
        base + "/echo?space=a%20b&flag&slash=%2f&duplicate=1&duplicate=2",
        options,
      );
      const original = wire.at(-1),
        call = entries.findLast(
          (e) => e.kind === "http" && e.phase === "complete",
        ),
        curl = buildCurl(call);
      assert.equal(
        call.url,
        base + original.url,
        "unredacted URL escaping and flags must match the real request",
      );
      assert(curl.command);
      assert(
        !curl.argv.includes("--data"),
        "literal data must use --data-raw to prevent local file reads",
      );
      if (call.request.body.base64)
        fs.writeFileSync(
          path.join(tmp, "request-body.bin"),
          Buffer.from(call.request.body.base64, "base64"),
        );
      if (call.request.encoding === "multipart")
        for (const p of call.request.body.value)
          if (p.body.base64)
            fs.writeFileSync(
              path.join(tmp, p.filename),
              Buffer.from(p.body.base64, "base64"),
            );
      await runCurl(curl.argv);
      const replay = wire.at(-1);
      assert.equal(replay.method, original.method);
      assert.equal(replay.url, original.url);
      if (call.request.encoding !== "multipart")
        assert.equal(
          replay.bytes.toString("hex"),
          original.bytes.toString("hex"),
        );
      else {
        assert(replay.bytes.includes(Buffer.from([0, 4, 255])));
        assert(replay.bytes.includes(Buffer.from("@literal")));
        assert(
          replay.headers["content-type"].startsWith(
            "multipart/form-data; boundary=",
          ),
        );
      }
      const powershell = buildCurl(call, "powershell");
      assert(powershell.command.startsWith("curl.exe "));
      if (process.platform === "win32" && call.request.encoding === "text") {
        await new Promise((resolve, reject) =>
          execFile(
            "pwsh",
            ["-NoProfile", "-NonInteractive", "-Command", powershell.command],
            { cwd: tmp },
            (err, out, stderr) =>
              err ? reject(Error(stderr || err.message)) : resolve(out),
          ),
        );
        assert.equal(
          wire.at(-1).bytes.toString("hex"),
          original.bytes.toString("hex"),
        );
      }
      cases++;
    }
    await ctx.get(base + "/params?overlap=old&space=a%20b", {
      params: { overlap: "new", extra: "x y" },
    });
    const parameterCall = entries.findLast(
      (e) => e.kind === "http" && e.phase === "complete",
    );
    assert.equal(
      parameterCall.url,
      base + wire.at(-1).url,
      "effective request parameters match SDK serialization",
    );
    let serializations = 0;
    const value = {
      toJSON() {
        serializations++;
        return { value: 7 };
      },
    };
    await ctx.post(base + "/custom", { data: value });
    assert.equal(
      serializations,
      1,
      "capture must not invoke custom serializers",
    );
    assert.equal(JSON.parse(wire.at(-1).bytes).value, 7);
    assert(
      entries
        .findLast((e) => e.kind === "http" && e.phase === "complete")
        .request.body.state.includes("custom serializer"),
    );
    const limitedEntries = [],
      limited = createCapture({
        options: { maxExchangeBytes: 1024 },
        attach: (b) => limitedEntries.push(JSON.parse(b)),
      });
    await limited.capture(
      {
        method: "POST",
        url: base + "/large",
        options: { data: { text: "x".repeat(10000) } },
      },
      () => ctx.post(base + "/large", { data: { text: "x".repeat(10000) } }),
    );
    assert(
      limitedEntries.some(
        (e) =>
          e.kind === "http" &&
          e.phase === "complete" &&
          e.response.status === 200,
      ),
      "configured exchange cap retains a completed request summary",
    );
    assert(
      limitedEntries.some((e) =>
        e.warnings?.some((w) => w.includes("Exchange capped")),
      ) || limitedEntries.some((e) => e.kind === "warning"),
    );
    console.log(
      JSON.stringify({
        status: "PASSED",
        realCurlReplays: cases,
        powershellReplay:
          process.platform === "win32" ? "PASSED" : "NOT RUN on this OS",
        fullJson: true,
        limitsExplicit: true,
        binaryValidation: true,
        redaction: true,
        customSerializerOnce: true,
      }),
    );
  } finally {
    await ctx.dispose();
    await new Promise((r) => server.close(r));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
