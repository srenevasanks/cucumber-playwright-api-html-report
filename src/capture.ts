import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { registerEvidenceOwner } from "./runtime-scope.js";
import type {
  APIRequest,
  APIRequestContext,
  APIResponse,
  Request,
} from "playwright";
import {
  body,
  headers,
  safeURL,
  structured,
  cleanText,
  sensitive,
  type CaptureOptions,
} from "./safety.js";
export type { CaptureOptions } from "./safety.js";
export const MIME = "application/vnd.cucumber-playwright-evidence+json";
export type RequestDefaults = NonNullable<
  Parameters<APIRequest["newContext"]>[0]
>;
export interface HttpEvidence {
  schema: "cucumber-playwright-evidence";
  version: 1;
  kind: "http";
  id: string;
  phase: "started" | "complete";
  order: number;
  started: number;
  elapsed: number | null;
  method: string;
  name?: string;
  url: string;
  query: [string, string][];
  request: {
    source: string;
    headers: unknown;
    body: unknown;
    params: unknown;
    encoding?: string;
    warnings?: string[];
    maxRedirects?: number;
    bodyPresent?: boolean;
  };
  response: {
    status: number | null;
    url?: string;
    headers: unknown;
    body: unknown;
  };
  error?: string;
  warnings: string[];
}
export interface AssertionEvidence {
  schema: "cucumber-playwright-evidence";
  version: 1;
  kind: "assertion";
  id: string;
  callId?: string;
  description: string;
  subject: string;
  expected: unknown;
  actual: unknown;
  passed: boolean;
  /** The public runner error count increased during this synchronous matcher. */
  nativeFailure?: boolean;
}
export interface EvidenceSink {
  scopeId?: string;
  attach: (data: string, mediaType: string) => unknown;
  options?: CaptureOptions;
  errorCount?: () => number;
}
const responseScopes = new WeakMap<
  APIResponse,
  { id: string; scopeId?: string }
>();
type CredentialState = { values: Set<string>; bytes: number };
const scopeCredentials = new Map<string, CredentialState>();
/** One recorder per Cucumber World. Correlation is owned by Cucumber's attachment envelope IDs. */
export class EvidenceRecorder {
  private sequence = 0;
  private responses = new WeakMap<APIResponse, string>();
  private credentials: CredentialState = { values: new Set(), bytes: 0 };
  /** Bounded, scenario-local credentials observed in real JSON. Never attached or persisted. */
  observeSensitive(value: unknown, key = "", depth = 0): void {
    if (depth > 12 || this.credentials.values.size >= 256) return;
    if (
      sensitive(key, this.sink.options) &&
      typeof value === "string" &&
      value &&
      value.length <= 4096
    ) {
      if (
        !this.credentials.values.has(value) &&
        this.credentials.bytes + Buffer.byteLength(value) <= 65536
      ) {
        this.credentials.values.add(value);
        this.credentials.bytes += Buffer.byteLength(value);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const child of value.slice(0, 100))
        this.observeSensitive(child, key, depth + 1);
    } else if (
      value &&
      typeof value === "object" &&
      [Object.prototype, null].includes(Object.getPrototypeOf(value))
    ) {
      for (const [name, descriptor] of Object.entries(
        Object.getOwnPropertyDescriptors(value),
      ).slice(0, 100))
        if ("value" in descriptor)
          this.observeSensitive(descriptor.value, name, depth + 1);
    }
  }
  private assertionValue(value: unknown, subject = ""): unknown {
    const scrub = (safe: unknown): unknown => {
      if (typeof safe === "string") {
        if (this.credentials.values.has(safe)) return "[REDACTED]";
        for (const credential of this.credentials.values)
          if (credential.length >= 8)
            safe = (safe as string).split(credential).join("[REDACTED]");
        return safe;
      }
      if (Array.isArray(safe)) return safe.map(scrub);
      if (safe && typeof safe === "object")
        return Object.fromEntries(
          Object.entries(safe).map(([key, item]) => [key, scrub(item)]),
        );
      return safe;
    };
    return scrub(structured(value, this.sink.options, subject));
  }
  readonly warnings: string[] = [];
  constructor(private sink: EvidenceSink) {
    if (sink.scopeId) {
      this.credentials = scopeCredentials.get(sink.scopeId) ?? this.credentials;
      scopeCredentials.set(sink.scopeId, this.credentials);
    }
  }
  releaseScope(): void {
    if (
      this.sink.scopeId &&
      scopeCredentials.get(this.sink.scopeId) === this.credentials
    )
      scopeCredentials.delete(this.sink.scopeId);
  }
  assertionErrorCount(): number | undefined {
    try {
      const n = this.sink.errorCount?.();
      return Number.isInteger(n) ? n : undefined;
    } catch {
      return undefined;
    }
  }
  unavailable(reason: string): void {
    const code = [
      "async-soft-assertion",
      "soft-assertion-outcome-unavailable",
    ].includes(reason)
      ? reason
      : "assertion-outcome-unavailable";
    this.warnings.push(code);
    void this.emit({
      schema: "cucumber-playwright-evidence",
      version: 1,
      kind: "warning",
      reason: code,
    });
  }
  private async emit(value: unknown): Promise<void> {
    try {
      let encoded = JSON.stringify(value);
      if (Buffer.byteLength(encoded) > 65536) {
        this.warnings.push("Evidence attachment exceeded 64 KiB");
        encoded = JSON.stringify({
          schema: "cucumber-playwright-evidence",
          version: 1,
          kind: "warning",
          message: "Evidence attachment exceeded 64 KiB; content omitted",
        });
      }
      await this.sink.attach(encoded, MIME);
    } catch {
      this.warnings.push("Evidence attachment failed");
    }
  }
  idFor(response: APIResponse): string | undefined {
    const own = this.responses.get(response);
    if (own) return own;
    const linked = responseScopes.get(response);
    return this.sink.scopeId && linked?.scopeId === this.sink.scopeId
      ? linked.id
      : undefined;
  }
  async note(value: unknown): Promise<void> {
    try {
      const o = this.sink.options ?? {};
      await this.emit({
        schema: "cucumber-playwright-evidence",
        version: 1,
        kind: "note",
        value:
          typeof value === "string"
            ? o.textBodies
              ? cleanText(value, o)
              : "[OMITTED: text policy]"
            : structured(value, o),
      });
    } catch {
      this.warnings.push("Note diagnostics incomplete");
    }
  }
  async artifact(name: string, mediaType: string): Promise<void> {
    if (
      !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,119}\.(zip|webm|mp4)$/i.test(name) ||
      name.includes("..")
    ) {
      this.warnings.push("Unsafe external artifact name omitted");
      return;
    }
    await this.emit({
      schema: "cucumber-playwright-evidence",
      version: 1,
      kind: "artifact",
      name,
      mediaType: cleanText(mediaType, this.sink.options),
    });
  }
  async capture(
    input: {
      method: string;
      url: string;
      name?: string;
      options?: Record<string, unknown>;
    },
    send: () => Promise<APIResponse>,
    defaults: RequestDefaults = {},
  ): Promise<APIResponse> {
    const options = this.sink.options ?? {},
      id = randomUUID(),
      order = ++this.sequence;
    let e: HttpEvidence | undefined;
    try {
      const o = input.options ?? {};
      let effectiveURL = input.url;
      try {
        const resolved = new URL(input.url, defaults.baseURL);
        const params = o.params;
        if (typeof params === "string") {
          const encoded = params.replace(/^\?/, "");
          if (encoded)
            resolved.search += (resolved.search ? "&" : "?") + encoded;
        } else if (params instanceof URLSearchParams)
          params.forEach((value, key) =>
            resolved.searchParams.append(key, value),
          );
        else if (params && typeof params === "object")
          for (const [key, value] of Object.entries(params))
            resolved.searchParams.append(key, String(value));
        effectiveURL = resolved.href;
      } catch {
        /* A redirected response cannot establish the original request URL. */
      }
      const effectiveHeaders: Record<string, string> = {};
      for (const source of [defaults.extraHTTPHeaders, o.headers])
        if (source && typeof source === "object")
          for (const [key, value] of Object.entries(source))
            effectiveHeaders[key.toLowerCase()] = String(value);
      const encoding = o.multipart
        ? "multipart"
        : o.form
          ? "form"
          : o.data === undefined
            ? "none"
            : Buffer.isBuffer(o.data)
              ? "binary"
              : typeof o.data === "object"
                ? "json"
                : "text";
      if (!effectiveHeaders["content-type"] && encoding === "json")
        effectiveHeaders["content-type"] = "application/json";
      if (!effectiveHeaders["content-type"] && encoding === "form")
        effectiveHeaders["content-type"] = "application/x-www-form-urlencoded";
      if (
        !effectiveHeaders["content-type"] &&
        ["text", "binary"].includes(encoding)
      )
        effectiveHeaders["content-type"] = "application/octet-stream";
      const credentials = (
        Array.isArray(defaults.httpCredentials)
          ? defaults.httpCredentials
          : defaults.httpCredentials
            ? [defaults.httpCredentials]
            : []
      ).find((c) => !c.origin || effectiveURL.startsWith(c.origin + "/"));
      if (credentials?.send === "always" && !effectiveHeaders.authorization)
        effectiveHeaders.authorization = "Basic [REDACTED]";
      e = {
        schema: "cucumber-playwright-evidence",
        version: 1,
        kind: "http",
        id,
        phase: "started",
        order,
        started: Date.now(),
        elapsed: null,
        method: input.method
          .toUpperCase()
          .replace(/[^A-Z]/g, "")
          .slice(0, 16),
        name: input.name ? cleanText(input.name, options) : undefined,
        ...safeURL(effectiveURL, options),
        request: {
          source:
            "Supported request options and supplied context defaults; implicit cookies and wire headers not exposed",
          encoding,
          maxRedirects:
            typeof o.maxRedirects === "number"
              ? o.maxRedirects
              : (defaults.maxRedirects ?? 20),
          bodyPresent:
            o.data !== undefined ||
            o.form !== undefined ||
            o.multipart !== undefined,
          warnings: [
            "Implicit cookies and transport headers are not reproduced",
            ...(!/^https?:\/\//.test(effectiveURL)
              ? ["Absolute URL unavailable: context baseURL was not supplied"]
              : []),
          ],
          headers: headers(effectiveHeaders, options),
          params: structured(o.params, options),
          body:
            encoding === "none"
              ? { state: "empty", bytes: 0 }
              : body(
                  o.data ?? o.form,
                  {
                    ...options,
                    bodies:
                      options.bodies !== false &&
                      options.requestBodies !== false,
                  },
                  effectiveHeaders["content-type"] ??
                    "application/octet-stream",
                ),
        },
        response: {
          status: null,
          headers: "Unavailable",
          body: { state: "unavailable" },
        },
        warnings: [],
      };
      if (o.multipart)
        e.request.body = {
          state: "omitted: multipart file contents",
          metadata: Object.keys(o.multipart)
            .slice(0, 100)
            .map((k) => ({
              field: cleanText(k, options),
              contents: "omitted",
            })),
        };
      await this.emit({
        ...e,
        url: e.url.slice(0, 256),
        query: [],
        request: {
          source: e.request.source,
          headers: "Unavailable while pending",
          params: "Unavailable",
          body: { state: "unavailable while pending" },
        },
        warnings: ["Completion evidence unavailable; request started"],
      });
    } catch {
      this.warnings.push("Evidence initialization failed");
    }
    let response: APIResponse | undefined;
    const clock = performance.now();
    try {
      response = await send();
      this.responses.set(response, id);
      responseScopes.set(response, { id, scopeId: this.sink.scopeId });
      registerEvidenceOwner(response, this);
      return response;
    } catch (error) {
      if (e)
        e.error =
          "Request threw without a returned APIResponse (transport or configured HTTP-status behavior). Raw error omitted.";
      throw error;
    } finally {
      if (e) {
        e.phase = "complete";
        e.elapsed = performance.now() - clock;
        try {
          if (response) {
            e.response.status = response.status();
            e.response.url = safeURL(response.url(), options).url;
            const h = response.headers();
            e.response.headers = headers(h, options);
            let rawBody: Buffer | undefined;
            if (options.bodies !== false && options.responseBodies !== false) {
              rawBody = await response.body();
              if (
                /json/i.test(h["content-type"] ?? "") &&
                rawBody.length <= (options.maxBodyBytes ?? 16384)
              ) {
                try {
                  this.observeSensitive(JSON.parse(rawBody.toString("utf8")));
                } catch {
                  /* Body policy reports malformed JSON. */
                }
              }
            }
            e.response.body =
              options.bodies === false || options.responseBodies === false
                ? { state: "omitted: response capture disabled" }
                : body(rawBody, options, h["content-type"] ?? "");
          }
        } catch {
          e.warnings.push("Response evidence incomplete");
        }
        if (
          Buffer.byteLength(JSON.stringify(e)) >
          Math.max(2048, Math.min(65536, options.maxExchangeBytes ?? 49152))
        ) {
          e.request = {
            source: e.request.source,
            headers: "Omitted: exchange cap",
            body: { state: "omitted: exchange cap" },
            params: "Omitted",
          };
          e.response.headers = "Omitted";
          e.response.body = { state: "omitted: exchange cap" };
          e.query = [];
          e.url = e.url.slice(0, 256);
          e.response.url = e.response.url?.slice(0, 256);
          e.warnings.push("Exchange capped");
        }
        e.warnings.push(...this.warnings.splice(0));
        await this.emit(e);
      } else
        await this.emit({
          schema: "cucumber-playwright-evidence",
          version: 1,
          kind: "warning",
          message: "Evidence initialization failed",
        });
    }
  }
  async newContext(
    api: APIRequest,
    options: RequestDefaults = {},
  ): Promise<APIRequestContext> {
    return this.instrument(await api.newContext(options), options);
  }
  instrument(
    request: APIRequestContext,
    defaults: RequestDefaults = {},
  ): APIRequestContext {
    const methods = new Set([
      "fetch",
      "get",
      "post",
      "put",
      "patch",
      "delete",
      "head",
    ]);
    return new Proxy(request, {
      get: (target, key) => {
        const original = Reflect.get(target, key, target);
        if (typeof original !== "function") return original;
        if (!methods.has(String(key))) return original.bind(target);
        return (...args: unknown[]) => {
          let o = args[1] as Record<string, unknown> | undefined;
          let url = typeof args[0] === "string" ? args[0] : "Unavailable";
          let inheritedMethod: string | undefined;
          if (
            key === "fetch" &&
            typeof args[0] === "object" &&
            args[0] !== null
          ) {
            const incoming = args[0] as Request;
            try {
              url = incoming.url();
              inheritedMethod = incoming.method();
              const data =
                o?.data === undefined && !o?.form && !o?.multipart
                  ? (incoming.postDataBuffer() ?? undefined)
                  : undefined;
              o = {
                headers: incoming.headers(),
                ...(data === undefined ? {} : { data }),
                ...o,
              };
            } catch {
              /* Metadata stays unavailable; the original operation is still invoked unchanged. */
            }
          }
          return this.capture(
            {
              method:
                key === "fetch"
                  ? String(
                      o?.method ??
                        inheritedMethod ??
                        (typeof args[0] === "string" ? "GET" : "UNAVAILABLE"),
                    )
                  : String(key),
              url,
              options: o,
            },
            () => original.apply(target, args),
            defaults,
          );
        };
      },
    });
  }
  recordAssertion(
    response: APIResponse | undefined,
    details: {
      description: string;
      subject: string;
      expected: unknown;
      actual: unknown;
      nativeFailure?: boolean;
    },
    passed: boolean,
  ): void {
    const o = this.sink.options ?? {};
    void this.emit({
      schema: "cucumber-playwright-evidence",
      version: 1,
      kind: "assertion",
      id: randomUUID(),
      callId: response ? this.idFor(response) : undefined,
      description: cleanText(details.description, o),
      subject: cleanText(details.subject, o),
      expected: this.assertionValue(details.expected, details.subject),
      actual: this.assertionValue(details.actual, details.subject),
      passed,
      nativeFailure:
        !passed && details.nativeFailure === true ? true : undefined,
    } satisfies AssertionEvidence);
  }
  /** Explicit assertion-to-response association, only when the caller supplies that response. */
  async check<T>(
    response: APIResponse | undefined,
    details: {
      description: string;
      subject?: string;
      expected: unknown;
      actual: unknown;
    },
    assertion: () => T | Promise<T>,
  ): Promise<T> {
    let passed = false;
    try {
      const result = await assertion();
      passed = true;
      return result;
    } finally {
      try {
        const o = this.sink.options ?? {};
        await this.emit({
          schema: "cucumber-playwright-evidence",
          version: 1,
          kind: "assertion",
          id: randomUUID(),
          callId: response ? this.idFor(response) : undefined,
          description: cleanText(details.description, o),
          subject: cleanText(details.subject ?? "unspecified", o),
          expected: this.assertionValue(details.expected, details.subject),
          actual: this.assertionValue(details.actual, details.subject),
          passed,
        } satisfies AssertionEvidence);
      } catch {
        this.warnings.push("Assertion diagnostics incomplete");
      }
    }
  }
}
export function createCapture(sink: EvidenceSink): EvidenceRecorder {
  return new EvidenceRecorder(sink);
}
