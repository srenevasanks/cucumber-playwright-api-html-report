import { headerEntries } from "./safety.js";
import type { ReportOptions, ExecutionStep } from "./model.js";
import type { HttpEvidence, AssertionEvidence } from "./capture.js";
import {
  cleanText,
  structured,
  safeURL,
  headers,
  normalizeBody,
} from "./safety.js";
const normalizedHeaders = (value: unknown, options: ReportOptions) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? headers(
        Object.fromEntries(
          Object.entries(value)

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
      const c: HttpEvidence = {
        schema: "cucumber-playwright-evidence",
        version: 1,
        kind: "http",
        id: cleanText(value.id, options),
        phase: value.phase === "complete" ? "complete" : "started",
        order: value.order,
        started: Number.isFinite(value.started) ? value.started : 0,
        completed: Number.isFinite(value.completed)
          ? value.completed
          : undefined,
        elapsed: value.elapsed,
        method: cleanText(value.method, options),
        ...safeURL(value.url, options),
        request: {
          source: cleanText(
            String(value.request.source ?? "Unavailable"),
            options,
          ),
          headers: normalizedHeaders(value.request.headers, options),
          body: normalizeBody(value.request.body, {
            ...options,
            bodies: options.bodies !== false && options.requestBodies !== false,
          }),
          options:
            value.request.options && typeof value.request.options === "object"
              ? Object.fromEntries(
                  Object.entries(value.request.options).filter(
                    ([k, v]) =>
                      [
                        "timeout",
                        "maxRetries",
                        "failOnStatusCode",
                        "ignoreHTTPSErrors",
                      ].includes(k) && ["number", "boolean"].includes(typeof v),
                  ),
                )
              : undefined,
          warnings: Array.isArray(value.request.warnings)
            ? value.request.warnings.map((w: any) =>
                cleanText(String(w), options),
              )
            : undefined,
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
          url:
            typeof value.response.url === "string"
              ? safeURL(value.response.url, options).url
              : undefined,
          headersArray: headerEntries(value.response.headersArray, options),
          headers: normalizedHeaders(value.response.headers, options),
          body: normalizeBody(value.response.body, {
            ...options,
            bodies:
              options.bodies !== false && options.responseBodies !== false,
          }),
        },
        errorCode:
          typeof value.errorCode === "string" &&
          /^(?:E[A-Z_]+|TIMEOUT)$/.test(value.errorCode)
            ? value.errorCode
            : undefined,
        error: value.error
          ? options.errorDetails
            ? cleanText(String(value.error), options)
            : "Request threw without a returned APIResponse. Raw details omitted by errorDetails policy."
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
      timestamp: Number.isFinite(value.timestamp) ? value.timestamp : undefined,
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
