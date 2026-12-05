import { createHash } from "node:crypto";
export interface CaptureOptions {
  bodies?: boolean;
  requestBodies?: boolean;
  responseBodies?: boolean;
  textBodies?: boolean;
  maxBodyBytes?: number;
  maxExchangeBytes?: number;
  /** Defaults protect memory, not payload format. Zero disables a byte limit. */
  maxEvidenceBytes?: number;
  maxDepth?: number;
  maxCollectionItems?: number;
  redact?: boolean;
  binaryBodies?: boolean;
  errorDetails?: boolean;
  secretValues?: string[];
  sensitiveKeys?: string[];
  safeBodyKeys?: string[];
  safeHeaderNames?: string[];
}
export const REDACTED = "[REDACTED]";
export function byteLimit(value: number | undefined, fallback: number): number {
  return value === 0
    ? Infinity
    : Number.isFinite(value) && value! > 0
      ? value!
      : fallback;
}
export const bodyLimit = (o: CaptureOptions = {}) =>
  byteLimit(o.maxBodyBytes, 8 * 1024 * 1024);
export const exchangeLimit = (o: CaptureOptions = {}) =>
  byteLimit(o.maxExchangeBytes, 32 * 1024 * 1024);
export const evidenceLimit = (o: CaptureOptions = {}) =>
  byteLimit(o.maxEvidenceBytes, 128 * 1024 * 1024);
export function cleanText(value: string, options: CaptureOptions = {}): string {
  let text = value.replace(/\u001b\[[0-9;]*m/g, "");
  for (const secret of options.secretValues ?? [])
    if (secret) text = text.split(secret).join(REDACTED);
  if (options.redact === false) return text;
  text = text.replace(/<([^\s/<>]+)[^>]*>/g, (tag, name) =>
    sensitive(name, options)
      ? tag
          .replace(/(\s+[^\s=<>]+\s*=\s*)"[^"]*"/g, '$1"[REDACTED]"')
          .replace(/(\s+[^\s=<>]+\s*=\s*)'[^']*'/g, "$1'[REDACTED]'")
      : tag,
  );
  const hidden: { start: number; end: number }[] = [];
  let active: { name: string; start: number; depth: number } | undefined;
  for (const match of text.matchAll(/<(\/?)([^\s/<>]+)[^>]*>/g)) {
    const closing = Boolean(match[1]),
      name = match[2].toLowerCase(),
      selfClosing = /\/\s*>$/.test(match[0]);
    if (active) {
      if (name === active.name) {
        if (closing) active.depth--;
        else if (!selfClosing) active.depth++;
      }
      if (active.depth === 0) {
        hidden.push({ start: active.start, end: match.index! });
        active = undefined;
      }
    } else if (!closing && !selfClosing && sensitive(name, options)) {
      if (hidden.length >= 256) {
        hidden.push({ start: match.index!, end: text.length });
        break;
      }
      active = { name, start: match.index! + match[0].length, depth: 1 };
    }
  }
  if (active) hidden.push({ start: active.start, end: text.length });
  for (const r of hidden.reverse())
    text = text.slice(0, r.start) + REDACTED + text.slice(r.end);
  return text
    .replace(
      /((?:password|passwd|token|secret|authorization|cookie|api[_-]?key|credential|session|email)["']?\s*[=:]\s*)"(?:\\[\s\S]|[^"\\])*(?:"|$)/gi,
      '$1"[REDACTED]"',
    )
    .replace(
      /((?:password|passwd|token|secret|authorization|cookie|api[_-]?key|credential|session|email)["']?\s*[=:]\s*)'(?:\\[\s\S]|[^'\\])*(?:'|$)/gi,
      "$1'[REDACTED]'",
    )
    .replace(/(?:Bearer\s+)[\w.\-]+/gi, REDACTED)
    .replace(/eyJ[\w-]+\.[\w-]+(?:\.[\w-]+)?/g, REDACTED)
    .replace(
      /((?:password|token|secret|authorization|cookie|api[_-]?key)["']?\s*[=:]\s*)[^\s&,;"<>]+/gi,
      "$1[REDACTED]",
    );
}
export function sensitive(key: string, options: CaptureOptions = {}): boolean {
  return (
    (options.redact !== false &&
      (/^(?:access|refresh|auth|authentication|private[_-]?key)$/i.test(
        key.replace(/^\$[.\[]|[\]\x22\x27]/g, ""),
      ) ||
        /password|passwd|token|secret|authorization|cookie|api.?key|credential|session|email/i.test(
          key,
        ))) ||
    (options.sensitiveKeys ?? []).some((k) =>
      key.toLowerCase().includes(k.toLowerCase()),
    )
  );
}
export function structured(
  value: unknown,
  options: CaptureOptions = {},
  key = "",
  depth = 0,
  stats?: { limited: boolean },
): unknown {
  if (sensitive(key, options)) return REDACTED;
  if (
    (typeof value === "number" || typeof value === "boolean") &&
    (options.secretValues ?? []).some(
      (secret) => secret && String(value).includes(secret),
    )
  )
    return REDACTED;
  if (depth > (options.maxDepth ?? 128)) {
    if (stats) stats.limited = true;
    return "[OMITTED: configured nesting depth limit]";
  }
  if (typeof value === "string") return cleanText(value, options);
  if (value === null || typeof value === "boolean" || typeof value === "number")
    return value;
  if (Array.isArray(value)) {
    const limit = options.maxCollectionItems || Infinity;
    if (value.length > limit && stats) stats.limited = true;
    return [
      ...value
        .slice(0, limit)
        .map((v) => structured(v, options, key, depth + 1, stats)),
      ...(value.length > limit
        ? [
            `[OMITTED: ${value.length - limit} items by configured collection limit]`,
          ]
        : []),
    ];
  }
  if (
    value &&
    typeof value === "object" &&
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    return "[UNAVAILABLE: non-JSON value]";
  if (value && typeof value === "object") {
    if (
      Object.keys(value).length > (options.maxCollectionItems || Infinity) &&
      stats
    )
      stats.limited = true;
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, options.maxCollectionItems || Infinity)
        .map(([k, v]) => [
          cleanText(k, options),
          structured(v, options, k, depth + 1, stats),
        ])
        .concat(
          Object.keys(value).length > (options.maxCollectionItems || Infinity)
            ? [["[OMITTED]", "Configured collection item limit reached"]]
            : [],
        ),
    );
  }
  return "[UNAVAILABLE]";
}
export function safeURL(
  input: string,
  options: CaptureOptions = {},
): { url: string; query: [string, string][] } {
  try {
    const u = new URL(input, "http://relative.invalid");
    const query: [string, string][] = [...u.searchParams].map(([k, v]) => [
      cleanText(k, options),
      sensitive(k, options) ? REDACTED : cleanText(v, options),
    ]);
    // Preserve signature-sensitive escaping, duplicate keys and valueless flags.
    // Only components actually changed by privacy policy are re-encoded.
    const search = u.search
      ? "?" +
        u.search
          .slice(1)
          .split("&")
          .map((segment) => {
            const equals = segment.indexOf("="),
              rawKey = equals < 0 ? segment : segment.slice(0, equals),
              rawValue = equals < 0 ? "" : segment.slice(equals + 1);
            const entry = [...new URLSearchParams(segment)][0];
            if (!entry) return segment;
            const [key, value] = entry,
              safeKey = cleanText(key, options),
              safeValue = sensitive(key, options)
                ? REDACTED
                : cleanText(value, options);
            return (
              (safeKey === key ? rawKey : encodeURIComponent(safeKey)) +
              (equals < 0 && safeValue === ""
                ? ""
                : "=" +
                  (safeValue === value
                    ? rawValue
                    : encodeURIComponent(safeValue)))
            );
          })
          .join("&")
      : "";
    const pathname = u.pathname
      .split("/")
      .map((s, i, parts) =>
        i > 1 && sensitive(decodeURIComponent(parts[i - 1]), options)
          ? REDACTED
          : (() => {
              const decoded = decodeURIComponent(s);
              const safe = cleanText(decoded, options);
              return safe === decoded ? s : encodeURIComponent(safe);
            })(),
      )
      .join("/");
    return {
      url:
        (u.host === "relative.invalid" ? "" : u.protocol + "//" + u.host) +
        pathname +
        search,
      query,
    };
  } catch {
    return { url: "[UNAVAILABLE URL]", query: [] };
  }
}
export function headers(
  value: Record<string, string> | undefined,
  options: CaptureOptions = {},
): unknown {
  if (!value)
    return "[UNAVAILABLE: context defaults and wire headers not exposed]";
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      cleanText(k, options),
      !sensitive(k, options)
        ? cleanText(v, options)
        : /^authorization$/i.test(k) && /^(Bearer|Basic)\s/i.test(v)
          ? v.split(/\s/)[0] + " " + REDACTED
          : REDACTED,
    ]),
  );
}
export function headerEntries(
  value: unknown,
  options: CaptureOptions = {},
): { name: string; value: string }[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter(
      (h) => h && typeof h.name === "string" && typeof h.value === "string",
    )
    .map((h) => ({
      name: cleanText(h.name, options),
      value: Object.values(
        headers({ [h.name]: h.value }, options) as Record<string, string>,
      )[0],
    }));
}
export interface BodyEvidence {
  state: string;
  value?: unknown;
  raw?: string;
  format?: string;
  contentType?: string;
  bytes?: number;
  capturedBytes?: number;
  limit?: number;
  base64?: string;
  sha256?: string;
  transformations?: string[];
  metadata?: unknown;
}
function safeJsonInput(
  value: unknown,
  seen = new WeakSet<object>(),
  depth = 0,
): boolean {
  if (value === null || typeof value !== "object")
    return !["function", "symbol", "bigint"].includes(typeof value);
  if (
    depth > 512 ||
    seen.has(value) ||
    ![Object.prototype, null, Array.prototype].includes(
      Object.getPrototypeOf(value),
    )
  )
    return false;
  seen.add(value);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const [key, d] of Object.entries(descriptors)) {
    if (key === "length" && Array.isArray(value)) continue;
    if (
      !("value" in d) ||
      (key === "toJSON" && typeof d.value === "function") ||
      !safeJsonInput(d.value, seen, depth + 1)
    ) {
      seen.delete(value);
      return false;
    }
  }
  seen.delete(value);
  return true;
}
export function body(
  value: unknown,
  options: CaptureOptions = {},
  contentType = "application/json",
): BodyEvidence {
  const limit = bodyLimit(options),
    info = {
      contentType: cleanText(contentType, options),
      limit: Number.isFinite(limit) ? limit : undefined,
    };
  if (options.bodies === false)
    return { ...info, state: "omitted: capture disabled" };
  if (value === undefined) return { ...info, state: "unavailable" };
  const transformations: string[] = [];
  if (options.redact !== false)
    transformations.push(
      "Automatic sensitive-field redaction enabled; displayed values may be redacted",
    );
  if (options.secretValues?.length)
    transformations.push("Configured secret-value redaction enabled");
  let raw: string | undefined, bytes: number;
  if (Buffer.isBuffer(value) || typeof value === "string") {
    const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value);
    bytes = buffer.length;
    if (!bytes) return { ...info, state: "empty", bytes: 0, capturedBytes: 0 };
    if (bytes > limit)
      return {
        ...info,
        state: "omitted: original exceeds configured body byte limit",
        bytes,
        capturedBytes: 0,
        transformations,
      };
    const binaryType =
      /^(image\/(?!svg)|audio\/|video\/|application\/(?:pdf|zip|gzip|x-(?:binary|zip|gzip|tar|7z|rar|bzip|xz)|octet-stream))/i.test(
        contentType,
      );
    const charset =
      /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType)?.[1] ?? "utf-8";
    if (!/^utf-?8$/i.test(charset))
      transformations.push(
        "Text decoded using declared charset " +
          charset +
          "; raw display/download is sanitized Unicode encoded as UTF-8",
      );
    try {
      raw =
        typeof value === "string"
          ? value
          : new TextDecoder(charset, { fatal: true, ignoreBOM: true }).decode(
              buffer,
            );
    } catch {
      /* Bytes remain binary. */
    }
    const binary =
      !raw ||
      raw.includes("\u0000") ||
      (binaryType && !/^application\/octet-stream/i.test(contentType));
    if (
      binary ||
      (binaryType && (!raw || /[\u0000-\u0008\u000e-\u001f]/.test(raw)))
    ) {
      if (options.binaryBodies === false)
        return {
          ...info,
          state: "omitted: binary capture disabled",
          bytes,
          capturedBytes: 0,
        };
      if (
        (options.secretValues ?? []).some(
          (secret) => secret && buffer.includes(Buffer.from(secret)),
        )
      )
        return {
          ...info,
          state:
            "omitted: configured secret found in binary; bytes cannot be safely rewritten",
          bytes,
          capturedBytes: 0,
        };
      return {
        ...info,
        state:
          "captured binary (opaque bytes; automatic field redaction unavailable)",
        format: "binary",
        bytes,
        capturedBytes: bytes,
        base64: buffer.toString("base64"),
        sha256: createHash("sha256").update(buffer).digest("hex"),
        transformations: [
          "Binary bytes are preserved unchanged; content is not inspected for unknown credentials",
        ],
      };
    }
    raw ??= buffer.toString("utf8");
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      /* Any UTF-8 payload remains investigable as inert text. */
    }
    if (parsed !== undefined) {
      const stats = { limited: false };
      const safe = structured(parsed, options, "", 0, stats),
        serialized = JSON.stringify(safe);
      const changed = serialized !== JSON.stringify(parsed);
      return {
        ...info,
        state: stats.limited
          ? "truncated: configured structure limit"
          : "captured (sanitized)",
        format: "json",
        value: safe,
        raw: changed ? serialized : raw,
        bytes,
        capturedBytes: Buffer.byteLength(changed ? serialized : raw),
        transformations: [
          ...transformations,
          ...(changed
            ? [
                "JSON reserialized after redaction or a configured structure limit",
              ]
            : []),
        ],
      };
    }
    if (options.textBodies === false)
      return {
        ...info,
        state: "omitted: text capture explicitly disabled",
        bytes,
        capturedBytes: 0,
      };
    const safe = cleanText(raw, options);
    const format =
      /html/i.test(contentType) || /^\s*<!doctype html/i.test(raw)
        ? "html"
        : /^\s*(?:<\?xml|<[^!])/i.test(raw)
          ? /html/i.test(contentType) ||
            /^\s*<!doctype html|^\s*<html/i.test(raw)
            ? "html"
            : "xml"
          : /csv/i.test(contentType)
            ? "csv"
            : "text";
    return {
      ...info,
      state: /json/i.test(contentType)
        ? "malformed JSON (inert text)"
        : "captured text (sanitized)",
      format,
      value: safe,
      raw: safe,
      bytes,
      capturedBytes: Buffer.byteLength(safe),
      transformations,
    };
  }
  let serialized: string;
  if (!safeJsonInput(value))
    return {
      ...info,
      state:
        "unavailable: custom serializer, accessor, cyclic or non-JSON request value; original SDK serialization preserved",
    };
  try {
    serialized = JSON.stringify(value);
  } catch {
    return { ...info, state: "unavailable: non-serializable request value" };
  }
  bytes = Buffer.byteLength(serialized ?? "");
  if (bytes > limit)
    return {
      ...info,
      state: "omitted: original exceeds configured body byte limit",
      bytes,
      capturedBytes: 0,
    };
  const stats = { limited: false };
  const safe = structured(JSON.parse(serialized), options, "", 0, stats);
  const safeRaw = JSON.stringify(safe);
  return {
    ...info,
    state: stats.limited
      ? "truncated: configured structure limit"
      : "captured (sanitized)",
    format: "json",
    value: safe,
    raw: safeRaw,
    bytes,
    capturedBytes: Buffer.byteLength(safeRaw),
    transformations,
  };
}
/** Strict second-pass validation. Binary is decoded, checked against limits/secrets and re-encoded. */
export function normalizeBody(
  input: any,
  options: CaptureOptions = {},
): BodyEvidence {
  if (options.bodies === false)
    return { state: "omitted: capture disabled by report policy" };
  if (!input || typeof input !== "object") return { state: "unavailable" };
  if (typeof input.base64 === "string" && input.format === "binary") {
    if (
      input.base64.length % 4 !== 0 ||
      /[^A-Za-z0-9+/=]/.test(input.base64) ||
      /=/.test(input.base64.slice(0, -2)) ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(input.base64.slice(-4))
    )
      return { state: "unavailable: malformed binary evidence" };
    const bytes = Buffer.from(input.base64, "base64");
    const captured = body(bytes, options, "application/x-binary");
    // Opaque download type is intentionally inert even if supplied MIME claims executable text.
    if (captured.base64)
      return {
        ...captured,
        contentType: cleanText(
          String(input.contentType ?? "application/octet-stream"),
          options,
        ),
      };
    return captured;
  }
  if (input.format === "multipart" && Array.isArray(input.value))
    return {
      state: cleanText(String(input.state ?? "captured multipart"), options),
      format: "multipart",
      value: input.value
        .filter((p: any) => p && typeof p.field === "string")
        .map((p: any) => ({
          field: cleanText(p.field, options),
          filename:
            typeof p.filename === "string"
              ? cleanText(p.filename.replace(/^.*[\\/]/, ""), options)
              : undefined,
          contentType:
            typeof p.contentType === "string"
              ? cleanText(p.contentType, options)
              : undefined,
          body: sensitive(p.field, options)
            ? {
                state: "captured (redacted sensitive field)",
                value: REDACTED,
                raw: REDACTED,
              }
            : normalizeBody(p.body, options),
        })),
      transformations: [
        "Multipart boundary and implicit wire headers are generated by Playwright and unavailable",
      ],
    };
  const result: BodyEvidence = {
    state: cleanText(
      typeof input.state === "string" ? input.state : "unavailable",
      options,
    ),
    bytes:
      Number.isFinite(input.bytes) && input.bytes >= 0
        ? input.bytes
        : undefined,
    capturedBytes:
      Number.isFinite(input.capturedBytes) && input.capturedBytes >= 0
        ? input.capturedBytes
        : undefined,
    limit:
      Number.isFinite(input.limit) && input.limit >= 0
        ? input.limit
        : undefined,
    contentType:
      typeof input.contentType === "string"
        ? cleanText(input.contentType, options)
        : undefined,
    format: ["json", "xml", "html", "csv", "text", "multipart"].includes(
      input.format,
    )
      ? input.format
      : undefined,
    metadata:
      input.metadata === undefined
        ? undefined
        : structured(input.metadata, options),
    transformations: Array.isArray(input.transformations)
      ? input.transformations
          .filter((x: unknown) => typeof x === "string")
          .map((x: string) => cleanText(x, options))
      : undefined,
  };
  if (
    typeof input.value === "string" &&
    options.textBodies === false &&
    input.format !== "json"
  ) {
    result.state = "omitted: text capture explicitly disabled";
    return result;
  }
  const normalizedStats = { limited: false };
  if (input.value !== undefined)
    result.value = structured(input.value, options, "", 0, normalizedStats);
  if (typeof input.raw === "string") {
    if (result.format === "json" && result.value !== undefined) {
      try {
        const parsed = structured(JSON.parse(input.raw), options);
        result.raw =
          JSON.stringify(parsed) === JSON.stringify(JSON.parse(input.raw))
            ? cleanText(input.raw, options)
            : JSON.stringify(parsed);
      } catch {
        result.raw = cleanText(input.raw, options);
      }
    } else result.raw = cleanText(input.raw, options);
  }
  if (normalizedStats.limited)
    result.state = "truncated: configured structure limit";
  const cost = Buffer.byteLength(
    JSON.stringify({ value: result.value, raw: result.raw }),
  );
  if (cost > bodyLimit(options) * 2 + 1024)
    return {
      ...result,
      state: "omitted: normalized body exceeds configured byte limit",
      value: undefined,
      raw: undefined,
    };
  return result;
}

export function safeError(
  error: unknown,
  options: CaptureOptions = {},
): string {
  let raw: unknown;
  try {
    raw =
      typeof error === "string"
        ? error
        : ((error as { message?: unknown; value?: unknown } | null)?.message ??
          (error as { value?: unknown } | null)?.value);
  } catch {
    /* Error rendering cannot replace the original thrown value. */
  }
  const msg = cleanText(typeof raw === "string" ? raw : "", options);
  if (options.errorDetails)
    return msg.replace(
      /(?:file:\/\/\/(?:[A-Za-z]:[\\/]|(?:Users|home|tmp|private|var|workspace)\/)|(?<!\w)[A-Za-z]:[\\/]|(?<![\w:/])\/(?:Users|home|tmp|private|var|workspace)\/)[^\s)]+/g,
      "[LOCAL PATH]",
    );
  const numeric = msg
    .split("\n")
    .filter((l) =>
      /^\s*(Expected|Received):\s*(?:\d+|true|false|null)\s*$/.test(l),
    );
  return (
    "Test/step error. Raw details omitted for privacy." +
    (numeric.length ? "\n" + numeric.join("\n") : "")
  );
}
