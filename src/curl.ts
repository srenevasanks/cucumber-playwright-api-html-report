import type { HttpEvidence } from "./capture.js";
export function payloadFileName(name: string): string {
  return (
    name.replace(/^.*[\\/]/, "").replace(/[^a-zA-Z0-9._-]/g, "_") ||
    "upload.bin"
  );
}
export function buildCurl(
  call: HttpEvidence,
  shell: "posix" | "powershell" = "posix",
): {
  command: string;
  argv: string[];
  warnings: string[];
} {
  const warnings = [...(call.request.warnings ?? []), ...call.warnings];
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(call.method))
    return {
      command: "",
      argv: [],
      warnings: [
        "Captured method is unavailable, redacted or not an HTTP token; no replay command generated",
      ],
    };
  if (!/^https?:\/\//i.test(call.url))
    return {
      command: "",
      argv: [],
      warnings: [
        "Absolute endpoint unavailable. Supply context baseURL to the capture integration.",
      ],
    };
  const argv = ["--request", call.method, "--url", call.url];
  if (typeof call.request.options?.timeout === "number")
    argv.push("--max-time", String(call.request.options.timeout / 1000));
  if (call.request.options?.ignoreHTTPSErrors === true) argv.push("--insecure");
  if (call.request.options?.maxRetries)
    warnings.push(
      "Configured SDK transport retry policy is recorded; cURL retry semantics differ and are not enabled automatically",
    );
  if (
    typeof call.request.maxRedirects === "number" &&
    call.request.maxRedirects > 0
  )
    argv.unshift(
      "--location",
      "--max-redirs",
      String(call.request.maxRedirects),
    );
  else if (call.request.maxRedirects === undefined)
    warnings.push(
      "Redirect configuration was not captured; redirects are not enabled in this command",
    );
  if (call.request.headers && typeof call.request.headers === "object") {
    for (const [name, value] of Object.entries(call.request.headers)) {
      if (
        /^(host|content-length|connection|accept-encoding|user-agent)$/i.test(
          name,
        )
      )
        continue;
      if (/^[!#$%&'*+.^_`|~\w-]+$/.test(name))
        argv.push(
          "--header",
          name + ": " + String(value).replace(/[\r\n]/g, " "),
        );
    }
  } else warnings.push("Request headers were not captured");
  const body = call.request.body as
    | {
        state?: string;
        value?: unknown;
        raw?: string;
        base64?: string;
        format?: string;
      }
    | undefined;
  if (body?.format === "multipart" && Array.isArray(body.value)) {
    for (const part of body.value as any[]) {
      if (part.body?.base64) {
        argv.push(
          "--form",
          part.field +
            "=@" +
            payloadFileName(part.filename || "upload.bin") +
            ";type=" +
            (part.contentType || "application/octet-stream"),
        );
        warnings.push(
          "Download the captured multipart file " +
            payloadFileName(part.filename || "upload.bin") +
            " beside the replay command first; cURL generates its own boundary",
        );
      } else if (part.body?.value !== undefined)
        argv.push("--form-string", part.field + "=" + String(part.body.value));
      else
        warnings.push(
          "Multipart part unavailable: " + part.field + "; replay is partial",
        );
    }
  } else if (body?.base64) {
    argv.push("--data-binary", "@request-body.bin");
    warnings.push(
      "Download the captured request-body.bin beside the replay command first",
    );
  } else if (
    body?.value !== undefined &&
    !/truncat|omitt|binary|multipart/.test(body.state ?? "")
  ) {
    const value =
      typeof body.raw === "string"
        ? body.raw
        : call.request.encoding === "form" &&
            typeof body.value === "object" &&
            body.value !== null
          ? new URLSearchParams(
              Object.entries(body.value).map(([key, value]) => [
                key,
                String(value),
              ]),
            ).toString()
          : typeof body.value === "string"
            ? (body.raw ?? body.value)
            : JSON.stringify(body.value);
    argv.push("--data-raw", value);
  } else if (
    body &&
    call.request.encoding !== "none" &&
    !/empty|unavailable/.test(body.state ?? "")
  )
    warnings.push("Request payload omitted or incomplete");
  if (
    (!body || /unavailable/.test(body.state ?? "")) &&
    (call.request.bodyPresent || call.request.encoding !== "none")
  )
    warnings.push("Request payload was not captured; this command is partial");
  if (body?.state === "empty" && call.request.bodyPresent)
    argv.push("--data-raw", "");
  // --data already selects POST and lets cURL apply the normal POST→GET redirect rules.
  if (
    call.method === "POST" &&
    call.request.maxRedirects &&
    argv.includes("--data-raw") &&
    argv[argv.indexOf("--data-raw") + 1] !== ""
  )
    argv.splice(argv.indexOf("--request"), 2);
  if (
    call.method === "POST" &&
    (call.request.maxRedirects ?? 0) > 0 &&
    argv.includes("--request")
  )
    warnings.push(
      "Redirect method changes for an empty POST may need manual replay",
    );
  if (
    (call.request.maxRedirects ?? 0) > 0 &&
    !["GET", "HEAD", "POST"].includes(call.method)
  )
    warnings.push("Method changes on 303 redirects may need manual replay");
  if (argv.some((value) => /\[REDACTED\]|%5BREDACTED%5D/i.test(value)))
    warnings.unshift("Replace [REDACTED] placeholders before replay");
  const quote = (value: string) =>
    "'" +
    (shell === "powershell"
      ? value.replace(/'/g, "''")
      : value.replace(/'/g, "'\\''")) +
    "'";
  let valueNext = false;
  const command =
    (shell === "powershell" ? "curl.exe " : "curl ") +
    argv
      .map((value) => {
        if (valueNext) {
          valueNext = false;
          return quote(value);
        }
        valueNext = !["--location", "--insecure"].includes(value);
        return value;
      })
      .join(" ");
  return { command, argv, warnings: [...new Set(warnings)] };
}
