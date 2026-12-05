import * as original from "@playwright/test";
import { wrapRequest } from "./auto-runtime.js";
import { instrumentTest } from "./playwright-fixtures.js";
export * from "@playwright/test";
export const request = wrapRequest(original.request);
const native = instrumentTest(original.test);
// Match the SDK's callable CommonJS module while retaining the derived TestType's own methods/symbols.
for (const [key, value] of Object.entries(original))
  if (
    !["test", "default", "request", "module.exports"].includes(key) &&
    !(key in native)
  )
    Object.defineProperty(native, key, {
      value,
      enumerable: true,
      configurable: true,
    });
export const test: typeof original.test = new Proxy(native, {
  get(target, key, receiver) {
    if (key === "test" || key === "default") return receiver;
    if (key === "request") return request;
    return Reflect.get(target, key, receiver);
  },
});
for (const key of ["test", "default"])
  Object.defineProperty(native, key, {
    get: () => test,
    enumerable: true,
    configurable: true,
  });
Object.defineProperty(native, "request", {
  get: () => request,
  enumerable: true,
  configurable: true,
});
export default test;
