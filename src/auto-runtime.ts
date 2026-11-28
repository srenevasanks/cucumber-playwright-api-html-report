import type { APIRequest, APIRequestContext } from "playwright";
import { world as currentWorld } from "@cucumber/cucumber";
import { createCapture, type EvidenceRecorder } from "./capture.js";
import type { CaptureOptions } from "./safety.js";
const stateKey = Symbol.for(
  "cucumber-playwright-api-html-report.capture-state.v1",
);
type State = { recorder: EvidenceRecorder; active: boolean };
let warned = false;
function warn(): void {
  if (!warned) {
    warned = true;
    process.stderr.write(
      "[cucumber-api-report] HTTP outside an active scenario World is not captured; no association was invented.\n",
    );
  }
}
export function beginScenario(
  world: {
    attach?: (...args: any[]) => any;
    parameters?: Record<string, any>;
  },
  options: CaptureOptions,
): void {
  const supplied = (world as any)[
    Symbol.for("cucumber-playwright-api-html-report.world-sink.v1")
  ];
  const attach = supplied?.attach ?? world.attach?.bind(world);
  if (typeof attach !== "function")
    throw Error(
      "Automatic API capture requires the public Cucumber World attachment interface",
    );
  const state = {} as State;
  state.active = true;
  state.recorder = createCapture({
    attach: (...args: any[]) => {
      if (!state.active) {
        warn();
        return;
      }
      return attach(...args);
    },
    options,
  });
  Object.defineProperty(world, stateKey, { value: state, configurable: true });
}
export function endScenario(world: object): void {
  const state = (world as any)[stateKey] as State | undefined;
  if (state) state.active = false;
}
export function automaticRecorder(): EvidenceRecorder | undefined {
  try {
    const state = (currentWorld as any)[stateKey] as State | undefined;
    return state?.active ? state.recorder : undefined;
  } catch {
    return undefined;
  }
}
export function wrapRequest(factory: APIRequest): APIRequest {
  return new Proxy(factory, {
    get(target, key) {
      const original = Reflect.get(target, key, target);
      if (key !== "newContext")
        return typeof original === "function"
          ? original.bind(target)
          : original;
      return async (options: Record<string, any> = {}) =>
        wrapContext(await target.newContext(options), options);
    },
  });
}
function wrapContext(
  raw: APIRequestContext,
  defaults: Record<string, any>,
): APIRequestContext {
  const methods = new Set([
    "get",
    "post",
    "put",
    "patch",
    "delete",
    "head",
    "fetch",
  ]);
  return new Proxy(raw, {
    get(target, key) {
      const original = Reflect.get(target, key, target);
      if (typeof original !== "function") return original;
      if (!methods.has(String(key))) return original.bind(target);
      return (...args: unknown[]) => {
        const active = automaticRecorder();
        if (!active) {
          warn();
          return original.apply(target, args);
        }
        const api = active.instrument(target, defaults);
        return (Reflect.get(api, key) as (...args: unknown[]) => unknown)(
          ...args,
        );
      };
    },
  });
}
