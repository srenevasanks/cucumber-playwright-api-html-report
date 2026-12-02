import type { EvidenceRecorder } from "./capture.js";
/** Framework adapters register a lookup; shared capture never imports a runner. */
const providers = new Set<() => EvidenceRecorder | undefined>();
export function registerRecorderProvider(
  provider: () => EvidenceRecorder | undefined,
): void {
  providers.add(provider);
}
export function currentRecorder(): EvidenceRecorder | undefined {
  for (const provider of providers) {
    try {
      const recorder = provider();
      if (recorder) return recorder;
    } catch {
      /* No active scope in this engine. */
    }
  }
  return undefined;
}
