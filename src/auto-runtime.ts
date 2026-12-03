import type { APIRequest, APIRequestContext } from "playwright";
import { currentRecorder, currentRecorderScope } from "./runtime-scope.js";
import { createCapture, type EvidenceRecorder } from "./capture.js";
import type { CaptureOptions } from "./safety.js";
import { worldSink, worldState, setWorldState } from "./world-scope.js";
const stateKey = Symbol.for(
  "cucumber-playwright-api-html-report.capture-state.v1",
);
type State = { recorder: EvidenceRecorder; active: boolean };
let warned = false;
function warn(): void {
  if (!warned) {
    warned = true;
    process.stderr.write(
      "[api-report] HTTP outside its owning capture scope is not captured; no association with another test was inferred.\n",
    );
  }
}
export function beginScenario(
  world: {
    attach?: (...args: any[]) => any;
    parameters?: Record<string, any>;
  },
  options: CaptureOptions,
  scopeId?: string,
): void {
  const supplied =
    worldSink(world) ??
    (world as any)[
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
    scopeId,
    attach: (...args: any[]) => {
      if (!state.active) {
        warn();
        return;
      }
      return attach(...args);
    },
    options,
  });
  setWorldState(world, state);
  if (Object.isExtensible(world))
    Object.defineProperty(world, stateKey, {
      value: state,
      configurable: true,
    });
}
export function endScenario(world: object): void {
  const state =
    worldState(world) ?? ((world as any)[stateKey] as State | undefined);
  if (state) {
    state.active = false;
    state.recorder.releaseScope();
  }
}
export function automaticRecorder(): EvidenceRecorder | undefined {
  return currentRecorder();
}
export function wrapRequest(factory: APIRequest): APIRequest {
  return new Proxy(factory, {
    get(target, key) {
      const original = Reflect.get(target, key, target);
      if (key !== "newContext")
        return typeof original === "function"
          ? original.bind(target)
          : original;
      return async (options: Record<string, any> = {}) => {
        const owner = automaticRecorder();
        const scope = { owner: owner ? new WeakRef(owner) : undefined };
        return wrapContext(await target.newContext(options), options, scope);
      };
    },
  });
}
export function wrapContext(
  raw: APIRequestContext,
  defaults: Record<string, any>,
  scope: { owner?: WeakRef<EvidenceRecorder> } = {
    owner: automaticRecorder() ? new WeakRef(automaticRecorder()!) : undefined,
  },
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
        const current = currentRecorderScope();
        const active = current?.recorder;
        if (
          !active ||
          (!current.asyncSafe && scope.owner?.deref() !== active)
        ) {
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
