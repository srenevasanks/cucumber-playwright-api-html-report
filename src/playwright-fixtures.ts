import type { TestInfo } from "@playwright/test";
import { createCapture } from "./capture.js";
import {
  registerRecorderProvider,
  registerEvidenceOwner,
} from "./runtime-scope.js";
import { wrapContext } from "./auto-runtime.js";
import {
  enterNativeTest,
  leaveNativeTest,
  nativeScopedRecorder,
} from "./execution-scope.js";
registerRecorderProvider(nativeScopedRecorder, true);
/** All integration uses public TestType.extend, test.info and TestInfo.attach. */
export function instrumentTest<T extends { extend: any; info: () => TestInfo }>(
  base: T,
): T {
  return base.extend({
    _apiReportEvidence: [
      async ({}, use: () => Promise<void>, info: TestInfo) => {
        const pending: Promise<unknown>[] = [];
        const options = (info.project.metadata as any)?.apiReport ?? {};
        const recorder = createCapture({
          options,
          errorCount: () => info.errors.length,
          attach: (body, contentType) => {
            const value = JSON.parse(body);
            const name =
              "api-evidence:" +
              (value.id ?? "warning") +
              ":" +
              (value.phase ?? value.kind);
            const promise = info.attach(name, { body, contentType });
            pending.push(promise);
            return promise;
          },
        });
        enterNativeTest(info, recorder);
        registerEvidenceOwner(info, recorder);
        try {
          await use();
        } finally {
          await Promise.all(pending);
          leaveNativeTest(info);
        }
      },
      { auto: true },
    ],
    request: async (
      { request, baseURL, extraHTTPHeaders, _apiReportEvidence }: any,
      use: any,
    ) => {
      void _apiReportEvidence;
      await use(wrapContext(request, { baseURL, extraHTTPHeaders }));
    },
  }) as T;
}
