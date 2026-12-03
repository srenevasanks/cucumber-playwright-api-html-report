export interface CaptureOptions {
  bodies?: boolean;
  requestBodies?: boolean;
  responseBodies?: boolean;
  textBodies?: boolean;
  maxBodyBytes?: number;
  maxExchangeBytes?: number;
  secretValues?: string[];
  sensitiveKeys?: string[];
  safeBodyKeys?: string[];
  safeHeaderNames?: string[];
}
export const REDACTED = "[REDACTED]";
export function cleanText(value: string, options: CaptureOptions = {}): string {
  let text = value.replace(/\u001b\[[0-9;]*m/g, "");
  for (const secret of options.secretValues ?? [])
    if (secret) text = text.split(secret).join(REDACTED);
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
    )
    .slice(0, 4096);
}
export function sensitive(key: string, options: CaptureOptions = {}): boolean {
  return (
    /^(?:access|refresh|auth|authentication|private[_-]?key)$/i.test(
      key.replace(/^\$[.\[]|[\]\x22\x27]/g, ""),
    ) ||
    /password|passwd|token|secret|authorization|cookie|api.?key|credential|session|email/i.test(
      key,
    ) ||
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
): unknown {
  if (sensitive(key, options)) return REDACTED;
  if (
    (typeof value === "number" || typeof value === "boolean") &&
    (options.secretValues ?? []).some(
      (secret) => secret && String(value).includes(secret),
    )
  )
    return REDACTED;
  if (depth > 12) return "[OMITTED: depth]";
  if (typeof value === "string") return cleanText(value, options);
  if (value === null || typeof value === "boolean" || typeof value === "number")
    return value;
  if (Array.isArray(value))
    return value
      .slice(0, 100)
      .map((v) => structured(v, options, key, depth + 1));
  if (
    value &&
    typeof value === "object" &&
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    return "[UNAVAILABLE: non-JSON value]";
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 100)
        .map(([k, v]) => [
          cleanText(k, options),
          structured(v, options, k, depth + 1),
        ]),
    );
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
    const pathname = u.pathname
      .split("/")
      .map((s, i, parts) =>
        i > 1 && sensitive(parts[i - 1], options)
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
        (query.length ? "?" + new URLSearchParams(query).toString() : ""),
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
export function body(
  value: unknown,
  options: CaptureOptions = {},
  contentType = "application/json",
): { state: string; value?: unknown; bytes?: number } {
  if (options.bodies === false) return { state: "omitted: capture disabled" };
  if (value === undefined) return { state: "unavailable" };
  const captureText = (raw: string, state: string) => {
    const limit = Math.max(0, Math.min(4096, options.maxBodyBytes ?? 16384)),
      bytes = Buffer.byteLength(raw),
      safe = Buffer.from(cleanText(raw, options));
    return {
      state:
        bytes > limit || safe.length > limit
          ? "truncated: sanitized text limit"
          : state,
      value: safe.subarray(0, limit).toString("utf8"),
      bytes,
    };
  };
  if (Buffer.isBuffer(value)) {
    if (!value.length) return { state: "empty", bytes: 0 };
    if (value.length > (options.maxBodyBytes ?? 16384))
      return {
        state: "truncated: original exceeds body limit",
        bytes: value.length,
      };
    if (!/json/i.test(contentType))
      return /^(text\/|application\/xml)/i.test(contentType) &&
        options.textBodies
        ? captureText(value.toString("utf8"), "captured text (explicit opt-in)")
        : { state: "omitted: free text or binary", bytes: value.length };
    try {
      value = JSON.parse(value.toString("utf8"));
    } catch {
      return options.textBodies
        ? captureText(
            (value as Buffer).toString("utf8"),
            "malformed JSON (inert text)",
          )
        : { state: "omitted: malformed JSON" };
    }
  }
  if (value === "") return { state: "empty", bytes: 0 };
  if (typeof value === "string" && /json/i.test(contentType)) {
    const bytes = Buffer.byteLength(value);
    if (bytes > (options.maxBodyBytes ?? 16384))
      return { state: "truncated: original exceeds body limit", bytes };
    try {
      value = JSON.parse(value);
    } catch {
      return options.textBodies
        ? captureText(value as string, "malformed JSON (inert text)")
        : { state: "omitted: malformed JSON" };
    }
  }
  if (typeof value === "string")
    return options.textBodies
      ? captureText(value, "captured text (explicit opt-in)")
      : { state: "omitted: raw text" };
  const safe = structured(value, options);
  if (Buffer.byteLength(JSON.stringify(safe)) > (options.maxBodyBytes ?? 16384))
    return { state: "truncated: sanitized body exceeds limit" };
  return { state: "captured (sanitized)", value: safe };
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
