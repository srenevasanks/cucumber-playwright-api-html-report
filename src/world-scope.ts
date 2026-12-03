import { AsyncLocalStorage } from "node:async_hooks";
import type { EvidenceRecorder } from "./capture.js";
import { withRecorderBinding } from "./runtime-scope.js";
export type WorldState = { active: boolean; recorder: EvidenceRecorder };
const states = new WeakMap<object, WorldState>(),
  sinks = new WeakMap<object, { attach: (...args: any[]) => any }>();
const frames = new AsyncLocalStorage<{ world: object; state?: WorldState }>();
export function registerWorldSink(
  world: object,
  attach: (...args: any[]) => any,
): void {
  sinks.set(world, { attach });
}
export function worldSink(world: object) {
  return sinks.get(world);
}
export function worldState(world: object): WorldState | undefined {
  const frame = frames.getStore();
  return frame?.world === world ? frame.state : states.get(world);
}
export function setWorldState(world: object, state: WorldState): void {
  states.set(world, state);
  const frame = frames.getStore();
  if (frame?.world === world) frame.state = state;
}
/** Cucumber's public definition wrapper preserves this, argument values, return identity and arity. */
export function bindWorldDefinition(
  fn: (...args: any[]) => any,
): (...args: any[]) => any {
  const wrapped = function (this: object, ...args: any[]) {
    const frame = { world: this, state: states.get(this) };
    return frames.run(frame, () =>
      withRecorderBinding(
        () => (frame.state?.active ? frame.state.recorder : undefined),
        () => Reflect.apply(fn, this, args),
      ),
    );
  };
  Object.defineProperty(wrapped, "length", { value: fn.length });
  Object.defineProperty(wrapped, "name", { value: fn.name });
  return wrapped;
}
