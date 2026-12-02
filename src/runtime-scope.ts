import type { EvidenceRecorder } from "./capture.js";
/** Framework adapters register a lookup; shared capture never imports a runner. */
const providers = new Set<{
  lookup: () => EvidenceRecorder | undefined;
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
  provider: () => EvidenceRecorder | undefined,
  asyncSafe = false,
): void {
  providers.add({ lookup: provider, asyncSafe });
}
export function currentRecorderScope():
  { recorder: EvidenceRecorder; asyncSafe: boolean } | undefined {
  for (const provider of providers) {
    try {
      const recorder = provider.lookup();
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
