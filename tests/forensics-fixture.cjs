const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6teAAAAAASUVORK5CYII=",
  "base64",
);
function zip() {
  const data = Buffer.from("value=7\n"),
    name = Buffer.from("value.txt");
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  const footer = Buffer.alloc(22);
  footer.writeUInt32LE(0x06054b50);
  footer.writeUInt16LE(1, 8);
  footer.writeUInt16LE(1, 10);
  footer.writeUInt32LE(central.length + name.length, 12);
  footer.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, footer]);
}
function pdf() {
  let result = "%PDF-1.4\n",
    offsets = [0];
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(result));
    result += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(result);
  result +=
    "xref\n0 5\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
      .join("") +
    "trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n" +
    xref +
    "\n%%EOF\n";
  return Buffer.from(result);
}
let deep = { value: 7 };
for (let n = 0; n < 25; n++) deep = { child: deep };
const large = {
  value: 7,
  text: "L".repeat(96 * 1024),
  items: Array.from({ length: 512 }, (_, i) => ({
    index: i,
    value: 7,
    label: "item-" + i,
  })),
  deep,
};
const cases = [
  [
    "json",
    "application/json",
    Buffer.from(
      JSON.stringify({ value: 7, nested: { array: [1, null, { value: 7 }] } }),
    ),
  ],
  ["array", "application/json", Buffer.from('[1,null,{"value":7}]')],
  ["large", "application/json", Buffer.from(JSON.stringify(large))],
  [
    "xml",
    "application/xml",
    Buffer.from("<root><value>7</value><token>forensics-secret</token></root>"),
  ],
  [
    "soap",
    "application/soap+xml",
    Buffer.from(
      '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><value>7</value></soap:Body></soap:Envelope>',
    ),
  ],
  [
    "html",
    "text/html",
    Buffer.from(
      "<!doctype html><html><body><h1>value=7</h1><script>globalThis.FORENSIC_XSS=1</script></body></html>",
    ),
  ],
  [
    "svg",
    "image/svg+xml",
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="globalThis.FORENSIC_XSS=2"><text>7</text></svg>',
    ),
  ],
  [
    "text",
    "text/plain; charset=utf-8",
    Buffer.from("value=7\n@literal text ☃"),
  ],
  ["csv", "text/csv", Buffer.from("name,value\nsnowman ☃,7\n")],
  [
    "latin1",
    "text/plain; charset=iso-8859-1",
    Buffer.from("caf\xe9 value=7", "latin1"),
  ],
  [
    "utf16",
    "text/plain; charset=utf-16le",
    Buffer.from("value=7 ☃", "utf16le"),
  ],
  ["graphql", "application/json", Buffer.from('{"data":{"value":7}}')],
  [
    "graphql-errors",
    "application/json",
    Buffer.from(
      '{"data":null,"errors":[{"message":"Expected GraphQL error"}]}',
    ),
  ],
  ["pdf", "application/pdf", pdf()],
  ["png", "image/png", png],
  ["zip", "application/zip", zip()],
  ["binary", "application/octet-stream", Buffer.from([0, 1, 2, 3, 127, 255])],
  ["malformed", "application/json", Buffer.from('{"value":7, broken')],
  ["invalid-type", "banana", Buffer.from("unexpected payload ☃")],
  ["empty", "text/plain", Buffer.alloc(0)],
  ["null", "application/json", Buffer.from("null")],
  ["no-content", "application/json", Buffer.alloc(0), 204],
  ...[202, 206, 207, 301, 302, 304, 400, 401, 403, 404, 409, 422, 429, 500].map(
    (status) => [
      "status-" + status,
      "application/json",
      status === 304
        ? Buffer.alloc(0)
        : Buffer.from(JSON.stringify({ value: 7, status })),
      status,
    ],
  ),
  ["stream", "text/plain", Buffer.from("chunk-0\nchunk-1\nchunk-2\n")],
  ["interim", "application/json", Buffer.from('{"value":7}')],
];
const byName = new Map(
  cases.map(([name, type, bytes, status = 200]) => [
    name,
    { type, bytes, status },
  ]),
);
const wire = new Map(),
  retries = new Map();
function reset() {
  wire.clear();
  retries.clear();
}
function handle(req, res) {
  const url = new URL(req.url, "http://localhost");
  if (!url.pathname.startsWith("/evidence/")) return false;
  const id = url.searchParams.get("verificationId"),
    name = url.pathname.slice("/evidence/".length);
  const record = {
    id,
    name,
    method: req.method,
    headers: { ...req.headers },
    request: Buffer.alloc(0),
    status: null,
    response: undefined,
  };
  wire.set(id, record);
  res.setHeader("x-request-id", id);
  res.setHeader(
    "traceparent",
    "00-" + id.replaceAll("-", "") + "-1234567890abcdef-01",
  );
  res.setHeader("x-duplicate", ["one", "two"]);
  const finish = (status, type, bytes) => {
    record.status = status;
    record.response = bytes;
    res.statusCode = status;
    res.setHeader("content-type", type);
    res.end(req.method === "HEAD" ? undefined : bytes);
  };
  const chunks = [];
  req.on("data", (b) => chunks.push(b));
  req.on("end", () => {
    record.request = Buffer.concat(chunks);
    if (name === "network-close") {
      req.socket.destroy();
      return;
    }
    if (name === "timeout") {
      const timer = setTimeout(
        () => finish(200, "application/json", Buffer.from('{"value":7}')),
        300,
      );
      res.on("close", () => clearTimeout(timer));
      return;
    }
    if (name === "retry-value") {
      const key = req.headers["x-scenario-key"];
      const n = (retries.get(key) || 0) + 1;
      retries.set(key, n);
      finish(
        200,
        "application/json",
        Buffer.from(
          JSON.stringify({ value: n < 3 ? 6 + n : 999, revision: n }),
        ),
      );
      return;
    }
    if (name === "redirect") {
      record.status = 302;
      record.response = Buffer.from("redirect");
      res.statusCode = 302;
      res.setHeader(
        "location",
        "/evidence/redirect-target?verificationId=" + id + "&redirectHop=1",
      );
      res.end(record.response);
      return;
    }
    if (name === "redirect-target") {
      finish(
        200,
        "application/json",
        Buffer.from('{"value":7,"redirected":true}'),
      );
      return;
    }
    if (name === "echo") {
      finish(
        200,
        "application/json",
        Buffer.from(
          JSON.stringify({
            value: 7,
            method: req.method,
            receivedBytes: record.request.length,
            contentType: req.headers["content-type"] ?? null,
          }),
        ),
      );
      return;
    }
    if (name === "page-1" || name === "page-2") {
      finish(
        200,
        "application/json",
        Buffer.from(
          JSON.stringify({
            value: 7,
            items: name === "page-1" ? [1, 2] : [3],
            next: name === "page-1" ? "/evidence/page-2" : null,
          }),
        ),
      );
      return;
    }
    const item = byName.get(name);
    if (!item) {
      finish(404, "text/plain", Buffer.from("Unknown fixture"));
      return;
    }
    if (name === "interim") {
      res.writeContinue();
      res.writeProcessing();
      res.writeEarlyHints({ link: "</unused>; rel=preload" });
    }
    if (name === "stream") {
      record.status = 200;
      record.response = item.bytes;
      res.statusCode = 200;
      res.setHeader("content-type", item.type);
      const parts = item.bytes.toString().split(/(?<=\n)/);
      let index = 0;
      const timer = setInterval(() => {
        if (index === parts.length) {
          clearInterval(timer);
          res.end();
        } else res.write(parts[index++]);
      }, 5);
      res.on("close", () => clearInterval(timer));
      return;
    }
    finish(item.status, item.type, item.bytes);
  });
  return true;
}
function clientSource(ts) {
  const any = ts ? ": any" : "";
  return String.raw`
async function formats(){const context=await request.newContext();try{
for(const item of ${JSON.stringify(cases.map(([name, type, bytes, status = 200]) => ({ name, status, bytes: bytes.length, base64: ["pdf", "png", "zip", "binary"].includes(name) ? bytes.toString("base64") : undefined })))} ){
 const url=route('GET','/evidence/'+item.name),startedAt=Date.now();const response=await context.get(url,{maxRedirects:0});appendFileSync('api-timings.ndjson',JSON.stringify({id:new URL(url).searchParams.get('verificationId'),startedAt,returnedAt:Date.now()})+'\n');strictEqual(response.status(),item.status);const bytes=await response.body();strictEqual(bytes.length,item.bytes);${ts ? "const data:any" : "const data"}=item.name==='large'?await response.json():undefined;if(data){strictEqual(data.text.length,98304);strictEqual(data.items.length,512);strictEqual(data.items[511].value,7);}if(item.base64)strictEqual(bytes.toString('base64'),item.base64);
}
for(const method of ['OPTIONS','TRACE','PROPFIND','M-SEARCH','REPORT','POST','PUT','PATCH','DELETE','HEAD']){const response=await context.fetch(route(method,'/evidence/echo'),{method});strictEqual(response.status(),200);}
const followed=await context.get(route('GET','/evidence/redirect'));strictEqual(followed.status(),200);const redirected=await followed.json();strictEqual(redirected.redirected,true);let next='/evidence/page-1',pages=0;while(next){const pageResponse=await context.get(route('GET',next));strictEqual(pageResponse.status(),200);const pageData=await pageResponse.json();strictEqual(pageData.value,7);next=pageData.next;pages++}strictEqual(pages,2);
for(const options of [{data:'@literal request ☃\nsecond line',headers:{'content-type':'text/plain'}},{data:'<soap:Envelope xmlns:soap="urn:soap"><soap:Body><value>7</value></soap:Body></soap:Envelope>',headers:{'content-type':'application/soap+xml'}},{data:'name,value\nalpha,7',headers:{'content-type':'text/csv'}},{data:'<html><script>globalThis.FORENSIC_XSS=3</script><body>7</body></html>',headers:{'content-type':'text/html'}},{form:(()=>{const f=new FormData();f.append('repeat','one');f.append('repeat','two');f.append('password','forensics-secret');return f})()},{data:Buffer.from([0,1,2,255])},{data:{query:'query { value }',variables:{nested:[1,2]}}},{data:{query:'query { missing }'}},{multipart:{note:'@literal multipart',password:'forensics-secret',upload:{name:'fixture.zip',mimeType:'application/zip',buffer:Buffer.from('${zip().toString("base64")}','base64')}}}]){let path='/evidence/echo';if(options.data&&typeof options.data==='object'&&'query' in options.data)path=options.data.query.includes('missing')?'/evidence/graphql-errors':'/evidence/graphql';const graph=path!=='/evidence/echo';const response=await context.post(route('POST',path),options);strictEqual(response.status(),200);const result=await response.json();if(graph){if(path.endsWith('graphql-errors')){strictEqual(result.errors.length,1);strictEqual(result.errors[0].message,'Expected GraphQL error')}else strictEqual(result.data.value,7)}else strictEqual(result.value,7);}
for(const name of ['network-close','timeout']){let thrown=false;try{await context.get(route('GET','/evidence/'+name),{timeout:75})}catch(error){thrown=true}strictEqual(thrown,true)}
}finally{await context.dispose()}}
async function hookFormats(context${any},label${ts ? ": string" : ""}){const picture=await context.get(route('GET','/evidence/png'),{headers:{'x-evidence-scope':label}});const bytes=await picture.body();strictEqual(bytes.length,${png.length});const posted=await context.post(route('POST','/evidence/echo'),{headers:{'x-evidence-scope':label},multipart:{note:'hook multipart',upload:{name:'fixture.zip',mimeType:'application/zip',buffer:Buffer.from('${zip().toString("base64")}','base64')}}});const result=await posted.json();strictEqual(result.value,7);}
`;
}
function expectedResponse(c) {
  const id = new URL(c.url).searchParams.get("verificationId");
  return wire.get(id);
}
function verifyCall(c, { limited = false } = {}) {
  const url = new URL(c.url),
    name = url.pathname.slice("/evidence/".length),
    r = expectedResponse(c);
  assert(r, "independent wire record missing");
  if (["network-close", "timeout"].includes(name)) {
    assert(c.error);
    assert.equal(c.response.status, null);
    return;
  }
  assert.equal(c.method, r.method, "actual HTTP method preserved");
  assert.equal(c.response.status, r.status);
  assert.equal(
    c.response.headers["x-request-id"],
    new URL(c.url).searchParams.get("verificationId"),
  );
  assert.deepEqual(
    c.response.headersArray
      .filter((h) => h.name.toLowerCase() === "x-duplicate")
      .map((h) => h.value),
    ["one", "two"],
    "duplicate header entries retained",
  );
  assert(c.response.headers.traceparent);
  const b = c.response.body;
  if (limited && r.response?.length > 512) {
    assert(/limit|cap/.test(b.state));
    assert.equal(b.value, undefined);
    return;
  }
  if (
    c.method === "HEAD" ||
    r.status === 204 ||
    r.status === 304 ||
    r.response?.length === 0
  ) {
    assert.equal(b.state, "empty");
    return;
  }
  if (["png", "pdf", "zip", "binary"].includes(name)) {
    assert(b.base64, "binary bytes missing " + name);
    assert.equal(
      Buffer.from(b.base64, "base64").toString("hex"),
      r.response.toString("hex"),
    );
    assert.equal(
      b.sha256,
      createHash("sha256").update(r.response).digest("hex"),
    );
    return;
  }
  assert(b.raw !== undefined, "inert raw content missing " + name);
  if (name === "xml") assert(!b.raw.includes("forensics-secret"));
  else if (name === "echo") {
    assert.equal(b.value.value, 7);
    const request = c.request.body;
    if (c.request.encoding === "multipart") {
      assert.equal(request.format, "multipart");
      const upload = request.value.find((p) => p.field === "upload");
      assert(upload?.body.base64);
      assert.equal(upload.body.base64, zip().toString("base64"));
      assert.equal(
        request.value.find((p) => p.field === "password")?.body.value ??
          "[REDACTED]",
        "[REDACTED]",
      );
    }
    if (c.request.encoding === "text")
      assert.equal(
        request.raw,
        r.request.toString("utf8"),
        "exact inert request text",
      );
    if (c.request.encoding === "form") {
      const sent = new URLSearchParams(r.request.toString("utf8")),
        captured = new URLSearchParams(request.raw);
      assert.deepEqual(captured.getAll("repeat"), sent.getAll("repeat"));
      assert.equal(captured.get("password"), "[REDACTED]");
    }
    if (c.request.encoding === "multipart") {
      assert(r.request.includes(zip()));
      assert(r.request.includes(Buffer.from("fixture.zip")));
    }
    if (c.request.encoding === "binary") {
      assert(c.request.body.base64);
      assert.equal(
        Buffer.from(c.request.body.base64, "base64").toString("hex"),
        r.request.toString("hex"),
      );
    }
  } else if (name === "large") {
    assert.equal(b.value.text.length, 98304);
    assert.equal(b.value.items.length, 512);
    assert.equal(b.value.items[511].value, 7);
    let deep = b.value.deep;
    for (let i = 0; i < 25; i++) deep = deep.child;
    assert.equal(deep.value, 7);
  } else if (name === "latin1") assert.equal(b.value, "café value=7");
  else if (name === "utf16") assert.equal(b.value, "value=7 ☃");
  else if (name === "retry-value") {
    assert.equal(b.value.value, JSON.parse(r.response).value);
  } else if (name === "redirect") {
    assert.equal(c.response.status, 200);
    assert(c.response.url.includes("/evidence/redirect-target"));
  } else if (name !== "xml")
    assert.equal(
      b.raw,
      r.response.toString("utf8"),
      "full raw response " + name,
    );
}
function verifyModel(data, mode, consumerRoot) {
  const all = [
      ...data.scenarios.flatMap((s) => s.attempts.flatMap((a) => a.calls)),
      ...data.runHooks.flatMap((h) => h.calls),
    ],
    evidence = all.filter((c) =>
      new URL(c.url).pathname.startsWith("/evidence/"),
    );
  assert(evidence.length > 40);
  assert.equal(
    new Set(data.forensics.timeline.map((e) => e.id)).size,
    data.forensics.timeline.length,
    "timeline identities include the actual execution attempt",
  );
  const timings = require("node:fs")
    .readFileSync(
      require("node:path").join(consumerRoot, "api-timings.ndjson"),
      "utf8",
    )
    .trim()
    .split("\n")
    .map(JSON.parse);
  for (const timing of timings) {
    const call = all.find(
      (c) => new URL(c.url).searchParams.get("verificationId") === timing.id,
    );
    assert(call);
    assert(
      call.started >= timing.startedAt && call.started <= timing.returnedAt,
    );
    assert(
      call.completed >= timing.startedAt && call.completed <= timing.returnedAt,
    );
    assert(
      call.elapsed >= 0 &&
        call.elapsed <= timing.returnedAt - timing.startedAt + 2,
    );
  }
  assert(evidence.some((c) => new URL(c.url).pathname === "/evidence/page-1"));
  assert(evidence.some((c) => new URL(c.url).pathname === "/evidence/page-2"));
  for (const c of evidence) verifyCall(c, { limited: mode === "forensicscap" });
  for (const item of cases)
    assert(
      evidence.some((c) => new URL(c.url).pathname === "/evidence/" + item[0]),
      "missing response format " + item[0],
    );
  const flatten = (steps) =>
    steps.flatMap((st) => [st, ...flatten(st.substeps ?? [])]);
  const publicSpans = flatten([
    ...data.scenarios.flatMap((s) => s.attempts.flatMap((a) => a.steps)),
    ...data.runHooks,
  ]);
  if (data.adapter !== "cucumber") {
    assert(publicSpans.some((st) => st.phase === "NATIVE_API_SPAN"));
    const assertions = publicSpans.filter(
      (st) => st.phase === "NATIVE_ASSERTION_SPAN",
    );
    assert(
      assertions.some(
        (st) => st.text.includes("toBeGreaterThan") && st.status === "PASSED",
      ),
    );
    assert(
      assertions.some(
        (st) =>
          st.text.includes("toBeGreaterThan") &&
          st.status === "FAILED" &&
          st.error,
      ),
      "unsupported operands retain actual public assertion failure",
    );
  }
  assert(data.forensics?.timeline.length > all.length * 2);
  assert(
    data.forensics.endpoints.some(
      (e) => e.path === "/evidence/large" && e.slowestId,
    ),
  );
  if (mode === "forensicsretry")
    for (const s of data.scenarios) {
      assert.equal(s.attempts.length, 3);
      assert.deepEqual(
        s.attempts.map(
          (a) =>
            a.calls.find(
              (c) => new URL(c.url).pathname === "/evidence/retry-value",
            ).response.body.value.value,
        ),
        [7, 8, 999],
      );
      assert(
        s.attempts[0].assertions.some(
          (a) => !a.passed && a.expected === 999 && a.actual === 7,
        ),
      );
      assert.equal(s.attempts[2].status, "PASSED");
    }
  return {
    mode,
    formats: cases.map((c) => c[0]),
    apiCalls: evidence.length,
    methods: [...new Set(evidence.map((c) => c.method))],
    requestFormats: [
      ...new Set(evidence.map((c) => c.request.body.format).filter(Boolean)),
    ],
    statuses: [...new Set(evidence.map((c) => c.response.status))],
    pagination: "Actual page-1 → page-2 flow verified",
    graphQL: "Actual POST queries, responses and errors verified",
    sdkTimingBounds: timings.length,
    binaryBytes: "EXACT",
    wireOwnership: "PASSED",
    interim1xx: "Not exposed by APIRequestContext; only final 200 recorded",
    streamChunks: "Not exposed; complete returned body verified",
    redirectHops:
      "Not individually exposed; initial and returned response URLs verified",
  };
}
module.exports = {
  cases,
  png,
  zip,
  wire,
  reset,
  handle,
  clientSource,
  verifyCall,
  verifyModel,
};
