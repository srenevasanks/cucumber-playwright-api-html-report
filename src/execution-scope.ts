import { AsyncLocalStorage } from "node:async_hooks";
import type { EvidenceRecorder } from "./capture.js";
import { withRecorderBinding } from "./runtime-scope.js";
import {
  withHookScope,
  trackHookUse,
  withoutHookScope,
  type HookScope,
} from "./hook-scope.js";
export { wrapRunHook, wrapStepHook } from "./hook-scope.js";
const storage = new AsyncLocalStorage<{ info: object } | undefined>();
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
export function nativeScopedRecorder(): EvidenceRecorder | undefined | null {
  const scope = storage.getStore();
  return scope ? (recorders.get(scope.info) ?? null) : undefined;
}
/** The argument is the runner's public callback TestInfo, never a global current-test guess. */
export function withTestInfoScope<T>(
  info: unknown,
  operation: () => T,
  meta?: HookScope,
): T {
  if (
    meta &&
    (meta.phase === "BEFORE_ALL" ||
      meta.phase === "AFTER_ALL" ||
      meta.phase === "BDD_WORKER_HOOK")
  )
    return storage.run(undefined, () =>
      withHookScope(
        {
          ...meta,
          worker: String((info as any)?.workerIndex ?? process.pid),
          project: (info as any)?.project?.name,
          shard: (info as any)?.config?.shard
            ? String((info as any).config.shard.current) +
              "/" +
              String((info as any).config.shard.total)
            : undefined,
        },
        operation,
        false,
        typeof (info as any)?.attach === "function"
          ? (info as any).attach.bind(info)
          : undefined,
        Array.isArray((info as any)?.errors)
          ? () => (info as any).errors.length
          : undefined,
      ),
    );
  if (!info || typeof info !== "object" || !known.has(info))
    return meta
      ? withHookScope(
          {
            ...meta,
            phase: "WORKER_FIXTURE",
            worker: String((info as any)?.workerIndex ?? process.pid),
            project: (info as any)?.project?.name,
            shard: (info as any)?.config?.shard
              ? String((info as any).config.shard.current) +
                "/" +
                String((info as any).config.shard.total)
              : undefined,
          },
          operation,
        )
      : operation();
  return withoutHookScope(() =>
    storage.run({ info }, () =>
      withRecorderBinding(() => recorders.get(info), operation),
    ),
  );
}
export function withFixtureInfoScope<Use extends (...args: any[]) => any, T>(
  info: unknown,
  use: Use,
  operation: (use: Use) => T,
  meta: HookScope,
): T {
  if (info && typeof info === "object" && known.has(info))
    return withTestInfoScope(info, () => operation(use));
  return storage.run(undefined, () =>
    withHookScope(
      {
        ...meta,
        phase: "WORKER_FIXTURE",
        worker: String((info as any)?.workerIndex ?? process.pid),
        project: (info as any)?.project?.name,
        shard: (info as any)?.config?.shard
          ? String((info as any).config.shard.current) +
            "/" +
            String((info as any).config.shard.total)
          : undefined,
      },
      () => operation(trackHookUse(use)),
    ),
  );
}
