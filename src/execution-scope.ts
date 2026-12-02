import { AsyncLocalStorage } from "node:async_hooks";
import type { EvidenceRecorder } from "./capture.js";
const storage = new AsyncLocalStorage<{ info: object }>();
const known = new WeakSet<object>();
const recorders = new WeakMap<object, EvidenceRecorder>();
export function enterNativeTest(
  info: object,
  recorder: EvidenceRecorder,
): void {
  known.add(info);
  recorders.set(info, recorder);
}
export function leaveNativeTest(info: object): void {
  recorders.delete(info);
}
export function nativeScopedRecorder(): EvidenceRecorder | undefined {
  const scope = storage.getStore();
  return scope ? recorders.get(scope.info) : undefined;
}
/** The argument is the runner's public callback TestInfo, never a global current-test guess. */
export function withTestInfoScope<T>(info: unknown, operation: () => T): T {
  if (!info || typeof info !== "object" || !known.has(info)) return operation();
  return storage.run({ info }, operation);
}
