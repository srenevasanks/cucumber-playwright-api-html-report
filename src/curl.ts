import type { HttpEvidence } from "./capture.js";
export function buildCurl(call: HttpEvidence): {
  command: string;
  argv: string[];
  warnings: string[];
} {
  const warnings = [...(call.request.warnings ?? []), ...call.warnings];
  if (!/^https?:\/\//i.test(call.url))
    return {
      command: "",
      argv: [],
      warnings: [
        "Absolute endpoint unavailable. Supply context baseURL to the capture integration.",
      ],
    };
  const argv = ["--request", call.method, "--url", call.url];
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
    { state?: string; value?: unknown } | undefined;
  if (
    body?.value !== undefined &&
    !/truncat|omitt|binary|multipart/.test(body.state ?? "")
  ) {
    const value =
      call.request.encoding === "form" &&
      typeof body.value === "object" &&
      body.value !== null
        ? new URLSearchParams(
            Object.entries(body.value).map(([key, value]) => [
              key,
              String(value),
            ]),
          ).toString()
        : typeof body.value === "string"
          ? body.value
          : JSON.stringify(body.value);
    argv.push("--data", value);
  } else if (body && !/empty|unavailable/.test(body.state ?? ""))
    warnings.push("Request payload omitted or incomplete");
  if (
    (!body || /unavailable/.test(body.state ?? "")) &&
    (call.request.bodyPresent || call.request.encoding !== "none")
  )
    warnings.push("Request payload was not captured; this command is partial");
  if (body?.state === "empty" && call.request.bodyPresent)
    argv.push("--data", "");
  // --data already selects POST and lets cURL apply the normal POST→GET redirect rules.
  if (
    call.method === "POST" &&
    call.request.maxRedirects &&
    argv.includes("--data") &&
    argv[argv.indexOf("--data") + 1] !== ""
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
  const quote = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'";
  let valueNext = false;
  const command =
    "curl " +
    argv
      .map((value) => {
        if (valueNext) {
          valueNext = false;
          return quote(value);
        }
        valueNext = value !== "--location";
        return value;
      })
      .join(" ");
  return { command, argv, warnings: [...new Set(warnings)] };
}
