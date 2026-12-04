import type { ReportOptions, ExecutionStep } from "./model.js";
import type { HttpEvidence, AssertionEvidence } from "./capture.js";
import { cleanText, structured, safeURL, headers } from "./safety.js";
const normalizedHeaders = (value: unknown, options: ReportOptions) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? headers(
        Object.fromEntries(
          Object.entries(value)
            .slice(0, 100)
            .filter(([, v]) => typeof v === "string"),
        ),
        options,
      )
    : "Unavailable or omitted";
export type OwnedEvidence = { value: any; owner: ExecutionStep };
export function normalizeEvidence(
  records: Map<string, OwnedEvidence>,
  assertionRecords: OwnedEvidence[],
  options: ReportOptions,
  validateAfterScopeMerge = false,
) {
  const calls = [...records.values()]
    .slice(0, options.maxRecords ?? 10000)
    .map(({ value, owner }) => {
      const normalizedBody = (input: any) => ({
        state: cleanText(
          typeof input?.state === "string" ? input.state : "unavailable",
          options,
        ),
        value:
          typeof input?.value === "string" && !options.textBodies
            ? "[OMITTED: text policy]"
            : input?.value === undefined
              ? undefined
              : structured(input.value, options),
        bytes: typeof input?.bytes === "number" ? input.bytes : undefined,
      });
      const c: HttpEvidence = {
        schema: "cucumber-playwright-evidence",
        version: 1,
        kind: "http",
        id: cleanText(value.id, options),
        phase: value.phase === "complete" ? "complete" : "started",
        order: value.order,
        started: Number.isFinite(value.started) ? value.started : 0,
        elapsed: value.elapsed,
        method: cleanText(value.method, options)
          .replace(/[^A-Z]/g, "")
          .slice(0, 16),
        ...safeURL(value.url, options),
        request: {
          source: cleanText(
            String(value.request.source ?? "Unavailable"),
            options,
          ),
          headers: normalizedHeaders(value.request.headers, options),
          body: normalizedBody(value.request.body),
          params: structured(value.request.params, options),
          encoding: [
            "json",
            "text",
            "form",
            "binary",
            "multipart",
            "none",
          ].includes(value.request.encoding)
            ? value.request.encoding
            : undefined,
          bodyPresent:
            typeof value.request.bodyPresent === "boolean"
              ? value.request.bodyPresent
              : undefined,
          maxRedirects:
            Number.isInteger(value.request.maxRedirects) &&
            value.request.maxRedirects >= 0
              ? value.request.maxRedirects
              : undefined,
        },
        response: {
          status: value.response.status,
          headers: normalizedHeaders(value.response.headers, options),
          body: normalizedBody(value.response.body),
        },
        error: value.error
          ? "Request threw without a returned APIResponse. Raw details omitted."
          : undefined,
        warnings: Array.isArray(value.warnings)
          ? value.warnings
              .slice(0, 16)
              .map((w: unknown) => cleanText(String(w), options))
          : [],
      };
      owner.calls.push(c);
      return c;
    });
  const assertions = assertionRecords.map(({ value, owner }) => {
    const v: AssertionEvidence = {
      schema: "cucumber-playwright-evidence",
      version: 1,
      kind: "assertion",
      id: cleanText(value.id, options),
      callId:
        typeof value.callId === "string"
          ? cleanText(value.callId, options)
          : undefined,
      passed: value.passed,
      nativeFailure:
        !value.passed && value.nativeFailure === true ? true : undefined,
      description: cleanText(String(value.description ?? "Assertion"), options),
      subject: cleanText(String(value.subject ?? "unspecified"), options),
      expected: structured(
        value.expected,
        options,
        String(value.subject ?? ""),
      ),
      actual: structured(value.actual, options, String(value.subject ?? "")),
    };
    if (
      !validateAfterScopeMerge &&
      v.callId &&
      !calls.some((c) => c.id === v.callId)
    )
      delete v.callId;
    owner.assertions.push(v);
    return v;
  });

  return { calls, assertions };
}
