import * as original from "playwright-core";
import { wrapRequest } from "./auto-runtime.js";
export * from "playwright-core";
export const request = wrapRequest(original.request);
export default { ...original, request };
