import * as original from "playwright";
import { wrapRequest } from "./auto-runtime.js";
export * from "playwright";
export const request = wrapRequest(original.request);
export default { ...original, request };
