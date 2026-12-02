import * as original from "@playwright/test";
import { wrapRequest } from "./auto-runtime.js";
import { instrumentTest } from "./playwright-fixtures.js";
export * from "@playwright/test";
export const test = instrumentTest(original.test);
export const request = wrapRequest(original.request);
export default test;
