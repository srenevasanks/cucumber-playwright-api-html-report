import { Before, After, Given, Then, type World } from "@cucumber/cucumber";
import assert from "node:assert/strict";
import type { APIRequestContext, APIResponse } from "playwright";
import type { EvidenceRecorder } from "../../dist/capture.js";
interface DiagnosticWorld extends World {
  api: APIRequestContext;
  response: APIResponse;
  evidence: EvidenceRecorder;
  seen: number;
}
Before(
  { tags: "@diag-before", name: "Diagnostic prerequisite hook" },
  function () {
    throw Error("Controlled Before hook failure: prerequisite not satisfied");
  },
);
After(
  { tags: "@diag-after", name: "Diagnostic cleanup hook" },
  async function (this: DiagnosticWorld) {
    await this.api.get("/cleanup");
    throw Error("Controlled After hook failure: cleanup failed");
  },
);
Given(
  "diagnostic execution skips with reason {string}",
  async function (this: DiagnosticWorld, reason: string) {
    // Keep diagnostic skip decisions in flight long enough to exercise both workers.
    await new Promise((resolve) => setTimeout(resolve, 150));
    await this.attach(
      JSON.stringify({ version: 1, reason }),
      "application/vnd.cucumber-playwright-skip+json",
    );
    return "skipped";
  },
);
Given("diagnostic execution skips without a reason", function () {
  return "skipped";
});
Given("diagnostic step throws an exception", function () {
  throw Error(
    "Controlled step exception: execution stopped before the next API call",
  );
});
Then("diagnostic continuation succeeds", function () {
  assert.ok(true);
});
Then(
  "diagnostic response parses as JSON",
  async function (this: DiagnosticWorld) {
    await this.response.json();
  },
);
async function check(
  world: DiagnosticWorld,
  description: string,
  expected: unknown,
  actual: unknown,
) {
  await world.evidence.check(
    world.response,
    { description, subject: "response", expected, actual },
    () =>
      assert.deepEqual(
        actual,
        expected,
        `${description}\nExpected: ${JSON.stringify(expected)}\nReceived: ${JSON.stringify(actual)}`,
      ),
  );
}
Then(
  "diagnostic response has required field",
  async function (this: DiagnosticWorld) {
    const body = await this.response.json();
    await check(
      this,
      "Required field present",
      true,
      Object.hasOwn(body, "requiredField"),
    );
  },
);
Then("diagnostic value is a string", async function (this: DiagnosticWorld) {
  const body = await this.response.json();
  await check(
    this,
    "Value must be a string",
    true,
    typeof body.value === "string",
  );
});
Then(
  "diagnostic response matches the schema",
  async function (this: DiagnosticWorld) {
    const body = await this.response.json();
    // JSON Schema subset exercised here: object, required properties, string and integer types.
    const schema = {
      type: "object",
      required: ["value", "name"],
      properties: { value: { type: "string" }, name: { type: "string" } },
    };
    const errors: string[] = [];
    if (typeof body !== schema.type || body === null)
      errors.push("Expected object");
    for (const key of schema.required)
      if (!Object.hasOwn(body, key))
        errors.push(`Missing required property: ${key}`);
    for (const [key, rule] of Object.entries(schema.properties))
      if (Object.hasOwn(body, key) && typeof body[key] !== rule.type)
        errors.push(
          `${key}: expected ${rule.type}, received ${typeof body[key]}`,
        );
    await this.evidence.check(
      this.response,
      {
        description: "JSON Schema: required name and string value",
        subject: "schema",
        expected: 0,
        actual: errors.length,
      },
      () => assert.equal(errors.length, 0, errors.join("; ")),
    );
  },
);
Then(
  "diagnostic retry succeeds on its second attempt",
  async function (this: DiagnosticWorld) {
    await check(
      this,
      "Attempt number must be at least two",
      true,
      this.seen >= 2,
    );
  },
);
