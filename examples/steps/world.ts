import {
  World,
  setWorldConstructor,
  Before,
  After,
  BeforeAll,
  AfterAll,
  Given,
  When,
  Then,
  setDefaultTimeout,
  type IWorldOptions,
  type DataTable,
} from "@cucumber/cucumber";
import {
  request,
  chromium,
  type APIRequestContext,
  type APIResponse,
} from "playwright";
import assert from "node:assert/strict";
import path from "node:path";
import { createCapture, type EvidenceRecorder } from "../../dist/capture.js";
export const secrets = [
  "SYNTHETIC_TOKEN_SECRET",
  "SYNTHETIC_BODY_SECRET",
  "SYNTHETIC_COOKIE_SECRET",
  "SYNTHETIC_TEXT_SECRET",
  "SYNTHETIC_QUERY_SECRET",
  "SYNTHETIC_LABEL_SECRET",
  "SYNTHETIC_HEADER_SECRET",
  "SYNTHETIC_FILE_SECRET",
];
class ApiWorld extends World {
  api!: APIRequestContext;
  raw!: APIRequestContext;
  evidence!: EvidenceRecorder;
  response?: APIResponse;
  resourceId = "";
  token = "";
  noTraffic = false;
  seen = 0;
  constructor(options: IWorldOptions) {
    super(options);
  }
}
setWorldConstructor(ApiWorld);
setDefaultTimeout(5000);
const attempts = new Map<string, number>();
BeforeAll({ name: "Run environment verification" }, function () {
  if (process.env.GLOBAL_FAIL === "before")
    throw Error("SYNTHETIC_GLOBAL_SECRET");
});
AfterAll({ name: "Run cleanup verification" }, function () {
  if (process.env.GLOBAL_FAIL === "after")
    throw Error("SYNTHETIC_GLOBAL_SECRET");
});
Before(
  { name: "Create isolated API client" },
  async function (this: ApiWorld, { pickle }) {
    this.noTraffic = pickle.tags.some((t) => t.name === "@no-api");
    this.seen = (attempts.get(pickle.id) ?? 0) + 1;
    attempts.set(pickle.id, this.seen);
    this.raw = await request.newContext({ baseURL: process.env.API_URL });
    this.evidence = createCapture({
      attach: this.attach.bind(this),
      options: {
        safeBodyKeys: ["name", "status", "value", "note"],
        secretValues: secrets,
        textBodies: true,
      },
    });
    this.api = this.evidence.instrument(this.raw, {
      baseURL: process.env.API_URL,
    });
    if (!this.noTraffic) await this.api.get("/health");
  },
);
Before(
  { name: "Controlled setup failure", tags: "@before-failure" },
  function () {
    throw Error("SYNTHETIC_SETUP_SECRET");
  },
);
Before({ name: "Skip deliberately", tags: "@skip" }, function () {
  return "skipped";
});
After({ name: "Dispose isolated API client" }, async function (this: ApiWorld) {
  if (!this.noTraffic) await this.api?.get("/cleanup");
  await this.raw?.dispose();
});
After(
  { name: "Controlled cleanup failure", tags: "@cleanup-failure" },
  async function (this: ApiWorld) {
    await this.api.get("/cleanup");
    throw Error("SYNTHETIC_CLEANUP_SECRET");
  },
);
Given("the API client is ready", function (this: ApiWorld) {
  assert(this.api);
});
Given("I authenticate with valid credentials", async function (this: ApiWorld) {
  this.response = await this.api.post("/auth", {
    data: { username: "qa", password: "SYNTHETIC_BODY_SECRET" },
  });
  this.token = (await this.response.json()).token;
});
When("I create a resource:", async function (this: ApiWorld, doc: string) {
  this.response = await this.api.post("/resources", {
    data: JSON.parse(doc),
    headers: { authorization: "Bearer " + this.token },
  });
  this.resourceId = (await this.response.json()).id;
});
When("I retrieve the resource", async function (this: ApiWorld) {
  this.response = await this.api.get("/resources/" + this.resourceId);
});
When(
  "I update the resource to {string}",
  async function (this: ApiWorld, name: string) {
    this.response = await this.api.patch("/resources/" + this.resourceId, {
      data: { name },
    });
  },
);
When("I delete the resource", async function (this: ApiWorld) {
  this.response = await this.api.delete("/resources/" + this.resourceId);
});
When("I GET {string}", async function (this: ApiWorld, url: string) {
  this.response = await this.api.get(url);
});
When(
  "I send {word} to {string}",
  async function (this: ApiWorld, method: string, url: string) {
    this.response = await this.api.fetch(url, {
      method,
      data: ["GET", "HEAD"].includes(method)
        ? undefined
        : { name: "example", password: "SYNTHETIC_BODY_SECRET" },
      params: { api_key: "SYNTHETIC_QUERY_SECRET" },
      headers: { "x-secret": "SYNTHETIC_HEADER_SECRET" },
    });
  },
);
Then(
  "the HTTP status is {int}",
  async function (this: ApiWorld, expected: number) {
    const actual = this.response?.status();
    await this.evidence.check(
      this.response,
      { description: "HTTP status", subject: "status", expected, actual },
      () =>
        assert.equal(
          actual,
          expected,
          `Expected: ${expected}\nReceived: ${actual}`,
        ),
    );
  },
);
Then(
  "the response value is {int}",
  async function (this: ApiWorld, expected: number) {
    const actual = (await this.response!.json()).value;
    await this.evidence.check(
      this.response,
      {
        description: "Response value",
        subject: "body.value",
        expected,
        actual,
      },
      () =>
        assert.equal(
          actual,
          expected,
          `Expected: ${expected}\nReceived: ${actual}`,
        ),
    );
  },
);
Then(
  "the resource name is {string}",
  async function (this: ApiWorld, name: string) {
    assert.equal((await this.response!.json()).name, name);
  },
);
When("three overlapping calls run", async function (this: ApiWorld) {
  const responses = await Promise.all([
    this.api.get("/slow"),
    this.api.get("/value"),
    this.api.get("/value"),
  ]);
  this.response = responses[1];
});
When("form and multipart calls run", async function (this: ApiWorld) {
  await this.api.post("/value", {
    form: { name: "example", password: "SYNTHETIC_BODY_SECRET" },
  });
  this.response = await this.api.post("/value", {
    multipart: {
      file: {
        name: "private.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("SYNTHETIC_FILE_SECRET"),
      },
      note: "private",
    },
  });
});
When("I send a table:", async function (this: ApiWorld, table: DataTable) {
  this.response = await this.api.post("/value", { data: table.hashes() });
});
When("the connection is refused", async function (this: ApiWorld) {
  this.response = await this.api.get("http://127.0.0.1:1/refused", {
    timeout: 200,
  });
});
When("the request times out", async function (this: ApiWorld) {
  this.response = await this.api.get("/slow", { timeout: 15 });
});
When("the HTTP client throws on status", async function (this: ApiWorld) {
  this.response = await this.api.get("/status/500", { failOnStatusCode: true });
});
Then("the first attempt fails", function (this: ApiWorld) {
  assert(this.seen > 1, "Expected: 1\nReceived: 0");
});
Then("failure happens before a step API request", function () {
  assert.fail("SYNTHETIC_ERROR_SECRET");
});
Then("this step is pending", function () {
  return "pending";
});
Then("this sentence is ambiguous", function () {});
Then("this sentence is ambiguous", function () {});
Then("evidence corruption is handled", async function (this: ApiWorld) {
  for (const value of [
    "{broken",
    '{"schema":"cucumber-playwright-evidence","version":99}',
    '{"schema":"cucumber-playwright-evidence","version":1,"kind":"http"}',
  ])
    await this.attach(
      value,
      "application/vnd.cucumber-playwright-evidence+json",
    );
  await this.attach("SYNTHETIC_UNSUPPORTED_SECRET", "application/x-unknown");
  await this.attach(
    JSON.stringify({ password: "SYNTHETIC_BODY_SECRET", value: 7 }),
    "application/json",
  );
});
When("a disabled body capture client is used", async function (this: ApiWorld) {
  const e = createCapture({
    attach: this.attach.bind(this),
    options: { requestBodies: false, responseBodies: false },
  });
  this.response = await e
    .instrument(this.raw)
    .post("/value", { data: { password: "SYNTHETIC_BODY_SECRET" } });
});
When("redirect following is disabled", async function (this: ApiWorld) {
  this.response = await this.api.get("/redirect", { maxRedirects: 0 });
});
Then("a browser screenshot is attached", async function (this: ApiWorld) {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext();
    await context.tracing.start({ screenshots: true, snapshots: true });
    const page = await context.newPage();
    await page.setContent("<h1>Local evidence demonstration</h1>");
    await this.attach(await page.screenshot(), "image/png");
    await context.tracing.stop({
      path: path.join(String(this.parameters.artifactsDir), "trace.zip"),
    });
    await this.evidence.artifact("trace.zip", "application/zip");
    await this.evidence.note(
      "Reviewed failure note token=SYNTHETIC_TOKEN_SECRET",
    );
    await context.close();
  } finally {
    await browser.close();
  }
});
Then("I attach safe technical JSON", async function (this: ApiWorld) {
  await this.attach(
    JSON.stringify({
      status: "ready",
      value: 7,
      password: "SYNTHETIC_BODY_SECRET",
    }),
    "application/json",
  );
});
When("a slow operation remains in flight", async function (this: ApiWorld) {
  this.response = await this.api.get("/slow?delay=15000");
});
