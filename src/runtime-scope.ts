import type { EvidenceRecorder } from "./capture.js";
import { AsyncLocalStorage } from "node:async_hooks";
const binding = new AsyncLocalStorage<{
  lookup: () => EvidenceRecorder | undefined;
  asyncSafe: boolean;
}>();
/** The innermost explicit framework callback owns its evidence, including after closure. */
export function withRecorderBinding<T>(
  lookup: () => EvidenceRecorder | undefined,
  operation: () => T,
): T {
  return binding.run({ lookup, asyncSafe: true }, operation);
}
/** Framework adapters register a lookup; shared capture never imports a runner. */
const providers = new Set<{
  lookup: () => EvidenceRecorder | undefined | null;
  asyncSafe: boolean;
}>();
const owners = new WeakMap<object, WeakRef<EvidenceRecorder>>();
export function registerEvidenceOwner(
  value: object,
  recorder: EvidenceRecorder,
): void {
  owners.set(value, new WeakRef(recorder));
}
export function evidenceOwner(value: object): EvidenceRecorder | undefined {
  return owners.get(value)?.deref();
}
export function registerRecorderProvider(
  provider: () => EvidenceRecorder | undefined | null,
  asyncSafe = false,
): void {
  providers.add({ lookup: provider, asyncSafe });
}
export function currentRecorderScope():
  { recorder: EvidenceRecorder; asyncSafe: boolean } | undefined {
  const bound = binding.getStore();
  if (bound) {
    const recorder = bound.lookup();
    return recorder ? { recorder, asyncSafe: bound.asyncSafe } : undefined;
  }
  for (const provider of providers) {
    try {
      const recorder = provider.lookup();
      if (recorder === null) return undefined;
      if (recorder) return { recorder, asyncSafe: provider.asyncSafe };
    } catch {
      /* No active scope in this engine. */
    }
  }
  return undefined;
}
export function currentRecorder(): EvidenceRecorder | undefined {
  return currentRecorderScope()?.recorder;
}
