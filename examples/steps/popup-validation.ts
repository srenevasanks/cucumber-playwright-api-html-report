import { When, Then, type World } from "@cucumber/cucumber";
import { chromium, type APIRequestContext, type APIResponse } from "playwright";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import type { EvidenceRecorder } from "../../dist/capture.js";
interface PopupWorld extends World {
  api: APIRequestContext;
  response: APIResponse;
  firstResponse: APIResponse;
  evidence: EvidenceRecorder;
  seen: number;
}
When("popup same-step validations run", async function (this: PopupWorld) {
  const start = performance.now(),
    r = await this.api.get("/value?name=private");
  this.response = r;
  const elapsed = performance.now() - start;
  await this.evidence.check(
    r,
    {
      description: "HTTP status",
      subject: "status",
      expected: 200,
      actual: r.status(),
    },
    () => assert.equal(r.status(), 200),
  );
  const value = (await r.json()).value;
  await this.evidence.check(
    r,
    {
      description: "JSONPath value",
      subject: "$.value",
      expected: 7,
      actual: value,
    },
    () => assert.equal(value, 7),
  );
  await this.evidence.check(
    r,
    {
      description: "Response time below 5000 ms",
      subject: "response.elapsed",
      expected: { maxMs: 5000 },
      actual: elapsed,
    },
    () => assert(elapsed < 5000),
  );
});
When("popup retrieves the first response", async function (this: PopupWorld) {
  this.response = this.firstResponse = await this.api.get("/value");
});
When("popup retrieves a second response", async function (this: PopupWorld) {
  this.response = await this.api.get("/status/404");
});
Then(
  "popup JSONPath {string} equals {int}",
  async function (this: PopupWorld, expression: string, expected: number) {
    assert.match(expression, /^\$\.[A-Za-z_]\w*$/);
    const key = expression.slice(2),
      actual = (await this.response.json())[key];
    await this.evidence.check(
      this.response,
      {
        description: "JSONPath validation",
        subject: expression,
        expected,
        actual,
      },
      () =>
        assert.equal(
          actual,
          expected,
          `JSONPath ${expression}\nExpected: ${expected}\nReceived: ${actual}`,
        ),
    );
  },
);
Then("popup validates the response header", async function (this: PopupWorld) {
  const actual = this.response.headers()["content-type"];
  await this.evidence.check(
    this.response,
    {
      description: "Response content-type header",
      subject: "headers.content-type",
      expected: { value: "application/json" },
      actual: { value: actual },
    },
    () => assert.equal(actual, "application/json"),
  );
});
Then(
  "popup validates the original first response again",
  async function (this: PopupWorld) {
    const actual = (await this.firstResponse.json()).value;
    await this.evidence.check(
      this.firstResponse,
      {
        description: "Earlier response value remains 7",
        subject: "$.value",
        expected: 7,
        actual,
      },
      () => assert.equal(actual, 7),
    );
  },
);
When("popup retrieves XML", async function (this: PopupWorld) {
  this.response = await this.api.get("/diagnostic-xml");
});
Then(
  "popup XPath {string} equals {string}",
  async function (this: PopupWorld, expression: string, expected: string) {
    const browser = await chromium.launch({ channel: "chrome" });
    let actual: string;
    try {
      const page = await browser.newPage();
      actual = await page.evaluate(
        ({ xml, expression }) => {
          const doc = new DOMParser().parseFromString(xml, "application/xml");
          if (doc.querySelector("parsererror"))
            throw Error("Invalid diagnostic XML");
          return doc.evaluate(
            expression,
            doc,
            null,
            XPathResult.STRING_TYPE,
            null,
          ).stringValue;
        },
        { xml: await this.response.text(), expression },
      );
    } finally {
      await browser.close();
    }
    await this.evidence.check(
      this.response,
      {
        description: "XPath validation",
        subject: expression,
        expected: { value: expected },
        actual: { value: actual },
      },
      () => assert.equal(actual, expected),
    );
  },
);
Then(
  "popup validates XML text and regular expression",
  async function (this: PopupWorld) {
    const actual = await this.response.text();
    const expected = "<customer><name>John</name></customer>";
    await this.evidence.check(
      this.response,
      {
        description: "XML text comparison",
        subject: "body.text",
        expected: { value: expected },
        actual: { value: actual },
      },
      () => assert.equal(actual, expected),
    );
    await this.evidence.check(
      this.response,
      {
        description: "XML body regular expression",
        subject: "body matches /<name>John<\\/name>/",
        expected: true,
        actual: /<name>John<\/name>/.test(actual),
      },
      () => assert.match(actual, /<name>John<\/name>/),
    );
  },
);
Then(
  "popup assertion fails without a response",
  async function (this: PopupWorld) {
    await this.evidence.check(
      undefined,
      {
        description: "Step-only prerequisite",
        subject: "prerequisite",
        expected: true,
        actual: false,
      },
      () =>
        assert.equal(
          false,
          true,
          "Controlled failure without any response association",
        ),
    );
  },
);
When(
  "popup retrieves the attempt-specific response",
  async function (this: PopupWorld) {
    this.response = await this.api.get(
      this.seen === 1 ? "/status/400" : "/status/200",
    );
  },
);
When(
  "popup captures all available body formats",
  async function (this: PopupWorld) {
    for (const url of ["/html", "/text", "/empty", "/malformed", "/binary"]) {
      const r = await this.api.get(url);
      await this.evidence.check(
        r,
        {
          description: "Body format HTTP status",
          subject: "status",
          expected: url === "/empty" ? 204 : 200,
          actual: r.status(),
        },
        () => assert.equal(r.status(), url === "/empty" ? 204 : 200),
      );
    }
  },
);

Then("popup validates with a fresh request", async function (this: PopupWorld) {
  const r = await this.api.get("/value");
  const actual = (await r.json()).value;
  await this.evidence.check(
    r,
    {
      description: "Fresh response value",
      subject: "$.value",
      expected: 7,
      actual,
    },
    () => assert.equal(actual, 7),
  );
});
