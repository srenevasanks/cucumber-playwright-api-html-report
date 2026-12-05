import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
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
/** Supported SDKs throw this control signal from skip/fixme inside fixtures.
 * WorkerInfo has no expectedStatus; never infer a skip from a child test outcome.
 * Unknown signals retain the native failure rather than being guessed as skips.
 */
function fixtureSkip(error: unknown): boolean {
  try {
    return (
      error instanceof Error &&
      error.constructor.name === "TestSkipError" &&
      error.message.startsWith("Test is skipped:")
    );
  } catch {
    return false;
  }
}
/** Public annotations also identify a new skip when an earlier hook already skipped. */
function observeSkip(info: unknown): () => boolean {
  const value = info as any;
  const count = () => {
    try {
      return Array.isArray(value?.annotations)
        ? value.annotations.filter(
            (a: any) => a?.type === "skip" || a?.type === "fixme",
          ).length
        : 0;
    } catch {
      return 0;
    }
  };
  let prior: unknown;
  try {
    prior = value?.expectedStatus;
  } catch {
    /* Optional public state unavailable. */
  }
  const annotations = count();
  return () => {
    try {
      return (
        value?.expectedStatus === "skipped" &&
        (prior !== "skipped" || count() > annotations)
      );
    } catch {
      return false;
    }
  };
}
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
  ) {
    const skipped = observeSkip(info);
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
        (error) =>
          fixtureSkip(error) && (skipped() || meta.phase === "BDD_WORKER_HOOK"),
      ),
    );
  }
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
      withRecorderBinding(
        () => recorders.get(info),
        () => {
          let marker: string | undefined;
          let skipped: (() => boolean) | undefined;
          const attach = (name: string, body: object) => {
            try {
              void Promise.resolve(
                (info as any).attach(name, {
                  contentType: "application/vnd.api-report-callback-hook+json",
                  body: JSON.stringify(body),
                }),
              ).catch(() => {});
            } catch {
              /* Native execution remains authoritative if a marker cannot attach. */
            }
          };
          if (
            meta &&
            /^(BDD_(BEFORE|AFTER)(_STEP)?|BEFORE_EACH|AFTER_EACH)$/.test(
              meta.phase,
            )
          ) {
            skipped = observeSkip(info);
            marker = "api-callback-hook:" + randomUUID();
            attach(marker, { phase: meta.phase });
          }
          if (!marker) return operation();
          const finished = (error?: unknown) => {
            if (marker && fixtureSkip(error) && skipped?.())
              attach(marker + ":skip", {
                owner: marker,
                phase: meta?.phase,
                status: "SKIPPED",
              });
          };
          try {
            const value = operation();
            if (value && typeof (value as any).then === "function")
              void Promise.resolve(value).then(() => finished(), finished);
            else finished();
            return value;
          } catch (error) {
            finished(error);
            throw error;
          }
        },
      ),
    ),
  );
}
/** BDD exposes public $test but does not create a span for unnamed step hooks. */
export function withBddStepHookScope<T>(
  info: unknown,
  test: { step: (name: string, operation: () => T) => Promise<Awaited<T>> },
  operation: () => T,
  meta: HookScope,
): Promise<Awaited<T>> {
  return test.step(meta.name, () => withTestInfoScope(info, operation, meta));
}
export function withFixtureInfoScope<Use extends (...args: any[]) => any, T>(
  info: unknown,
  use: Use,
  operation: (use: Use) => T,
  meta: HookScope,
): T {
  if (info && typeof info === "object" && known.has(info))
    return withTestInfoScope(info, () => {
      const skipped = observeSkip(info);
      const failed = (error: unknown) => {
        if (!fixtureSkip(error) || !skipped()) return;
        try {
          void Promise.resolve(
            (info as any).attach("api-fixture-skip:" + randomUUID(), {
              contentType: "application/vnd.api-report-callback-hook+json",
              body: JSON.stringify({
                phase: "PLAYWRIGHT_FIXTURE",
                status: "SKIPPED",
              }),
            }),
          ).catch(() => {});
        } catch {
          /* Public native results remain authoritative when attachment fails. */
        }
      };
      try {
        const value = operation(use);
        if (value && typeof (value as any).then === "function")
          void Promise.resolve(value).then(undefined, failed);
        return value;
      } catch (error) {
        failed(error);
        throw error;
      }
    });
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
      false,
      undefined,
      undefined,
      fixtureSkip,
    ),
  );
}
