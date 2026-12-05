/* Investigation tools reuse the approved disclosures, tables, buttons and dialog. */
function downloadBytes(bytes, name) {
  const url = URL.createObjectURL(
    new Blob([bytes], { type: "application/octet-stream" }),
  );
  const link = el("a", "Download " + name, "copy-btn");
  link.href = url;
  link.download = payloadFileName(name);
  link.addEventListener(
    "click",
    () => setTimeout(() => URL.revokeObjectURL(url), 60000),
    { once: true },
  );
  return link;
}
function decodedBytes(value) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
function formattedXml(raw) {
  // Formatting is display-only. Mixed-content lines and original raw text remain available.
  let indent = 0;
  return raw
    .replace(/>\s*</g, ">\n<")
    .split("\n")
    .map((line) => {
      const text = line.trim();
      if (/^<\//.test(text)) indent = Math.max(0, indent - 1);
      const out = "  ".repeat(Math.min(indent, 128)) + text;
      if (
        /^<[^!?/][^>]*>$/.test(text) &&
        !/<\//.test(text) &&
        !/\/>$/.test(text)
      )
        indent++;
      return out;
    })
    .join("\n");
}
function renderPayload(parent, value, section, isRequest, filename) {
  const state = value?.state ?? "unavailable";
  parent.append(
    el(
      "p",
      state +
        (value?.bytes !== undefined
          ? " · Original bytes: " + value.bytes
          : "") +
        (value?.capturedBytes !== undefined
          ? " · Captured bytes: " + value.capturedBytes
          : "") +
        (value?.limit !== undefined
          ? " · Configured limit: " + value.limit + " bytes"
          : ""),
      "body-state",
    ),
  );
  if (value?.transformations?.length)
    parent.append(el("p", value.transformations.join(" · "), "scope-note"));
  if (value?.format === "multipart" && Array.isArray(value.value)) {
    parent.append(el("h3", "Multipart parts"));
    for (const part of value.value) {
      const d = el("details"),
        s = el(
          "summary",
          part.field + (part.filename ? " · " + part.filename : ""),
        );
      d.append(s);
      renderPayload(d, part.body, section, true, part.filename);
      parent.append(d);
    }
    return;
  }
  if (value?.base64) {
    const bytes = decodedBytes(value.base64),
      name = filename || (isRequest ? "request-body.bin" : "response-body.bin");
    parent.append(downloadBytes(bytes, name));
    if (value.sha256)
      section(parent, "SHA-256 of captured bytes", value.sha256, true);
    let mime;
    if (
      bytes[0] === 137 &&
      bytes[1] === 80 &&
      bytes[2] === 78 &&
      bytes[3] === 71
    )
      mime = "image/png";
    else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
      mime = "image/jpeg";
    else if (String.fromCharCode(...bytes.slice(0, 6)).match(/^GIF8[79]a$/))
      mime = "image/gif";
    else if (
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
    )
      mime = "image/webp";
    if (mime) {
      const image = el("img");
      image.className = "body-image";
      image.alt = "Captured raster response preview";
      image.src = "data:" + mime + ";base64," + value.base64;
      parent.append(image);
    } else
      parent.append(
        el(
          "p",
          "In-report preview unavailable for this binary type. Download preserves the captured bytes; HTML, SVG, PDF and other active document content is never executed here.",
          "scope-note",
        ),
      );
    const d = el("details");
    d.append(
      el("summary", "Binary evidence metadata"),
      el(
        "pre",
        pretty({
          contentType: value.contentType,
          bytes: value.bytes,
          sha256: value.sha256,
        }),
        "code",
      ),
    );
    parent.append(d);
    return;
  }
  if (
    value?.value !== undefined &&
    !(value.value === "" && /empty/.test(state))
  ) {
    section(
      parent,
      "Body",
      value.format === "xml" ? formattedXml(String(value.value)) : value.value,
      true,
    );
    const raw = typeof value.raw === "string" ? value.raw : pretty(value.value);
    const disclosure = el("details");
    disclosure.append(el("summary", "Raw captured content (sanitized)"));
    section(disclosure, "Raw content", raw, true);
    disclosure.append(
      downloadBytes(
        new TextEncoder().encode(raw),
        filename || (isRequest ? "request-body.txt" : "response-body.txt"),
      ),
    );
    parent.append(disclosure);
  } else
    section(
      parent,
      "Body",
      "",
      false,
      /empty/.test(state)
        ? "No " + (isRequest ? "request" : "response") + " body"
        : state,
    );
}
function classifyCall(x) {
  const linked = x.a.assertions.filter((a) => a.callId === x.c.id),
    answer = [];
  if (x.c.error)
    answer.push(
      "SDK request threw without a returned APIResponse" +
        (x.c.errorCode
          ? " · Observed SDK error code: " + x.c.errorCode
          : " · Transport versus configured HTTP-status rejection cannot be established from a returned response"),
    );
  else
    answer.push(
      "HTTP " +
        (x.c.response.status ?? "unavailable") +
        " received; HTTP status alone does not determine the test result",
    );
  if (linked.some((a) => !a.passed))
    answer.push("Actual linked assertion failure");
  else if (linked.length)
    answer.push("All recorded response-linked assertions passed");
  else answer.push("No assertion is directly linked to this response");
  const response = x.c.response.body?.value;
  if (
    response &&
    typeof response === "object" &&
    Array.isArray(response.errors) &&
    response.errors.length
  )
    answer.push(
      "Response contains an errors array (for example GraphQL); expected/unexpected application behavior is not inferred",
    );
  answer.push(
    "DNS/TLS/socket timing, redirect-hop exchanges, interim 1xx and stream chunks are unavailable from APIRequestContext. SDK duration and returned body are retained.",
  );
  return answer.join("\n");
}
function valueDifferences(left, right, path = "$", out = []) {
  if (Object.is(left, right)) return out;
  if (
    left &&
    right &&
    typeof left === "object" &&
    typeof right === "object" &&
    Array.isArray(left) === Array.isArray(right)
  ) {
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
      const child = path + "[" + JSON.stringify(key) + "]";
      if (!Object.hasOwn(left, key) || !Object.hasOwn(right, key))
        out.push({
          path: child,
          expected: Object.hasOwn(left, key) ? left[key] : "[NOT PRESENT]",
          actual: Object.hasOwn(right, key) ? right[key] : "[NOT PRESENT]",
        });
      else valueDifferences(left[key], right[key], child, out);
    }
  } else
    out.push({
      path,
      expected: left,
      actual: right,
      expectedType: left === null ? "null" : typeof left,
      actualType: right === null ? "null" : typeof right,
    });
  return out;
}
function differenceDisclosure(expected, actual, label = "Value differences") {
  const d = el("details"),
    summary = el("summary", label);
  d.append(summary);
  d.addEventListener("toggle", () => {
    if (!d.open || d.dataset.loaded) return;
    d.dataset.loaded = "true";
    const changes = valueDifferences(expected, actual);
    d.append(
      el(
        "p",
        changes.length +
          " differing values; types and missing properties are preserved.",
        "scope-note",
      ),
    );
    if (!changes.length) return;
    let page = 0;
    const rows = el("div"),
      pager = el("div");
    d.append(
      rows,
      pager,
      downloadBytes(
        new TextEncoder().encode(JSON.stringify(changes, null, 2)),
        "differences.json",
      ),
    );
    const fill = () => {
      rows.replaceChildren();
      for (const c of changes.slice(page * 50, page * 50 + 50))
        rows.append(el("pre", JSON.stringify(c, null, 2), "code"));
      pager.replaceChildren(
        btn("Previous differences", () => {
          page = Math.max(0, page - 1);
          fill();
        }),
        el(
          "span",
          " " +
            (page * 50 + 1) +
            "–" +
            Math.min(changes.length, (page + 1) * 50) +
            " of " +
            changes.length +
            " ",
        ),
        btn("Next differences", () => {
          page = Math.min(Math.floor((changes.length - 1) / 50), page + 1);
          fill();
        }),
      );
    };
    fill();
  });
  return d;
}
function bodySnapshot(body) {
  return body?.base64
    ? {
        state: body.state,
        bytes: body.bytes,
        sha256: body.sha256 ?? body.base64,
      }
    : body?.format === "multipart"
      ? {
          state: body.state,
          parts: body.value?.map((p) => ({
            field: p.field,
            filename: p.filename,
            body: bodySnapshot(p.body),
          })),
        }
      : body?.format === "json"
        ? { state: body.state, value: body.value }
        : { state: body?.state, raw: body?.raw ?? body?.value };
}
function requestSnapshot(c, a) {
  return {
    method: c.method,
    url: c.url,
    request: { headers: c.request.headers, body: bodySnapshot(c.request.body) },
    response: {
      status: c.response.status,
      url: c.response.url,
      headers: c.response.headers,
      body: bodySnapshot(c.response.body),
    },
    error: c.error,
    errorCode: c.errorCode,
    assertions: a.assertions
      .filter((v) => v.callId === c.id)
      .map((v) => ({
        description: v.description,
        subject: v.subject,
        passed: v.passed,
        expected: v.expected,
        actual: v.actual,
      })),
  };
}
function retryComparison(s) {
  const d = el("details", undefined, "attempt-details");
  d.dataset.retryComparison = s.id;
  d.append(el("summary", "Compare retry evidence", "attempt-summary"));
  d.addEventListener("toggle", () => {
    if (!d.open || d.dataset.loaded) return;
    d.dataset.loaded = "true";
    d.append(
      el(
        "p",
        "Comparison candidates use the same named scope, method, path and occurrence. This is positional alignment, not proof of request identity or API dependency. Missing calls remain explicit.",
        "scope-note",
      ),
    );
    const left = el("select"),
      right = el("select"),
      output = el("div");
    left.setAttribute("aria-label", "Earlier attempt to compare");
    right.setAttribute("aria-label", "Later attempt to compare");
    for (const a of s.attempts) {
      left.append(new Option(attemptName(a), a.id));
      right.append(new Option(attemptName(a), a.id));
    }
    left.value = s.attempts[0].id;
    right.value = s.attempts.at(-1).id;
    const fill = () => {
      output.replaceChildren();
      const a = s.attempts.find((a) => a.id === left.value),
        b = s.attempts.find((a) => a.id === right.value);
      const align = (attempt) => {
        const keys = new Map(),
          seen = new Map();
        for (const c of attempt.calls) {
          const st = attempt.steps.find((st) =>
            st.calls.some((v) => v.id === c.id),
          );
          let path = c.url;
          try {
            path = new URL(c.url).pathname;
          } catch {}
          const base =
              (st?.phase ?? "unscoped") +
              " / " +
              (st?.text ?? "unscoped") +
              " / " +
              c.method +
              " " +
              path,
            n = (seen.get(base) ?? 0) + 1;
          seen.set(base, n);
          keys.set(base + " / occurrence " + n, c);
        }
        return keys;
      };
      const aa = align(a),
        bb = align(b);
      output.append(
        differenceDisclosure(
          a.assertions.map((v) => ({
            description: v.description,
            subject: v.subject,
            expected: v.expected,
            actual: v.actual,
            passed: v.passed,
          })),
          b.assertions.map((v) => ({
            description: v.description,
            subject: v.subject,
            expected: v.expected,
            actual: v.actual,
            passed: v.passed,
          })),
          "All assertion differences between selected attempts",
        ),
      );
      for (const key of new Set([...aa.keys(), ...bb.keys()])) {
        const ca = aa.get(key),
          cb = bb.get(key),
          row = el("details");
        row.append(el("summary", key));
        for (const [attempt, c, side] of [
          [a, ca, "Earlier"],
          [b, cb, "Later"],
        ]) {
          if (c)
            row.append(
              btn(
                side +
                  " · " +
                  attemptName(attempt) +
                  " · HTTP " +
                  (c.response.status ?? "none"),
                (event) =>
                  openCall(
                    {
                      s,
                      a: attempt,
                      c,
                      step: attempt.steps.find((st) =>
                        st.calls.some((v) => v.id === c.id),
                      ),
                      f: features.get(s.featureId),
                    },
                    event?.currentTarget,
                  ),
              ),
            );
          else
            row.append(
              el("p", side + ": no corresponding captured call", "body-state"),
            );
        }
        row.append(
          differenceDisclosure(
            ca ? requestSnapshot(ca, a) : "[NO CALL]",
            cb ? requestSnapshot(cb, b) : "[NO CALL]",
            "Request, response and linked assertion differences",
          ),
        );
        output.append(row);
      }
    };
    d.append(left, right, output);
    left.onchange = right.onchange = fill;
    fill();
  });
  return d;
}
function forensicCall(id) {
  const known = calls.find((v) => v.c.id === id);
  if (known) return known;
  for (const h of data.runHooks) {
    const c = h.calls.find((c) => c.id === id);
    if (c)
      return {
        s: { id: h.id, name: "Run scope · " + h.text, featureId: "" },
        a: {
          id: h.id,
          number: 0,
          steps: [h],
          calls: h.calls,
          assertions: h.assertions,
        },
        c,
        step: h,
      };
  }
}
function renderInvestigation() {
  if (!data.forensics) return;
  const f = data.forensics,
    root = $("dashboardView"),
    d = el("details", undefined, "attempt-details");
  d.id = "executionTimeline";
  d.append(
    el(
      "summary",
      "Execution timeline and first observed failure",
      "attempt-summary",
    ),
  );
  d.addEventListener("toggle", () => {
    if (!d.open || d.dataset.loaded) return;
    d.dataset.loaded = "true";
    for (const note of f.notes) d.append(el("p", note, "scope-note"));
    const first = f.timeline.filter((e) => f.firstFailures.includes(e.id));
    d.append(
      el(
        "p",
        first.length
          ? "Earliest observed failure: " +
              new Date(first[0].at).toISOString() +
              " · " +
              first.map((e) => e.label + " · " + e.kind).join(" | ") +
              (first.length > 1
                ? " · Same timestamp; exact order unavailable"
                : "")
          : "No failure with an available timestamp",
        first.length ? "error" : "body-state",
      ),
    );
    if (f.unknownFailures.length)
      d.append(
        el(
          "p",
          f.unknownFailures.length +
            " failures have unavailable timestamps; their order cannot be established.",
          "scope-note",
        ),
      );
    const query = el("input"),
      kind = el("select"),
      outcome = el("select"),
      rows = el("div"),
      pager = el("div");
    query.type = "search";
    query.placeholder = "Search timeline";
    query.setAttribute("aria-label", "Search execution timeline");
    kind.setAttribute("aria-label", "Timeline event kind");
    outcome.setAttribute("aria-label", "Timeline outcome");
    kind.append(new Option("All events", ""));
    for (const k of new Set(f.timeline.map((e) => e.kind)))
      kind.append(new Option(k, k));
    outcome.append(
      new Option("All outcomes", ""),
      new Option("Actual failures", "failures"),
    );
    for (const s of new Set(f.timeline.map((e) => e.outcome)))
      outcome.append(new Option(s, s));
    let page = 0;
    const fill = () => {
      const filtered = f.timeline.filter(
        (e) =>
          (!kind.value || e.kind === kind.value) &&
          (!outcome.value ||
            (outcome.value === "failures"
              ? e.failure
              : e.outcome === outcome.value)) &&
          JSON.stringify(e).toLowerCase().includes(query.value.toLowerCase()),
      );
      rows.replaceChildren();
      const table = el("table", undefined, "metrics"),
        head = el("tr");
      for (const t of [
        "UTC timestamp / source",
        "Operation / scope",
        "Outcome",
        "Evidence",
      ])
        head.append(el("th", t));
      table.append(head);
      for (const e of filtered.slice(page * 50, page * 50 + 50)) {
        const row = el("tr"),
          when = el(
            "td",
            e.at === null ? "Unavailable" : new Date(e.at).toISOString(),
          ),
          evidence = el("td");
        when.append(el("small", " · " + e.timestampSource));
        row.append(
          when,
          el("td", e.kind + " · " + e.label),
          el("td", e.outcome),
        );
        if (e.callId) {
          const call = forensicCall(e.callId);
          if (call)
            evidence.append(
              btn("Open request", (event) =>
                openCall(call, event?.currentTarget),
              ),
            );
        }
        if (e.error) {
          const detail = el("details");
          detail.append(
            el("summary", "Execution error"),
            el("pre", e.error, "code"),
          );
          evidence.append(detail);
        }
        if (e.assertionId) {
          const all = [
              ...data.scenarios.flatMap((s) =>
                s.attempts.flatMap((a) => a.assertions),
              ),
              ...data.runHooks.flatMap((h) => h.assertions),
            ],
            a = all.find((a) => a.id === e.assertionId);
          if (a)
            evidence.append(
              differenceDisclosure(
                a.expected,
                a.actual,
                "Assertion values and differences",
              ),
            );
        }
        row.append(evidence);
        table.append(row);
      }
      rows.append(table);
      pager.replaceChildren(
        btn("Previous timeline page", () => {
          page = Math.max(0, page - 1);
          fill();
        }),
        el(
          "span",
          " " + filtered.length + " events · Page " + (page + 1) + " ",
        ),
        btn("Next timeline page", () => {
          page = Math.min(
            Math.max(0, Math.ceil(filtered.length / 50) - 1),
            page + 1,
          );
          fill();
        }),
      );
    };
    d.append(query, kind, outcome, rows, pager);
    for (const input of [query, kind, outcome])
      input.addEventListener(input === query ? "input" : "change", () => {
        page = 0;
        fill();
      });
    fill();
  });
  root.append(d);
  const stats = el("details", undefined, "attempt-details");
  stats.id = "endpointStatistics";
  stats.append(
    el("summary", "Endpoint durations and slowest requests", "attempt-summary"),
  );
  stats.addEventListener("toggle", () => {
    if (!stats.open || stats.dataset.loaded) return;
    stats.dataset.loaded = "true";
    stats.append(
      el(
        "p",
        "Grouped by actual method and URL path. Query parameters remain in request details. Durations measure the SDK call, not DNS/TLS/network phases.",
        "scope-note",
      ),
    );
    const table = el("table", undefined, "metrics"),
      head = el("tr");
    for (const t of [
      "Method / path",
      "Calls / timed",
      "Mean / min / p95 / max",
      "HTTP / SDK outcomes",
      "Slowest capture",
    ])
      head.append(el("th", t));
    table.append(head);
    for (const e of f.endpoints) {
      const row = el("tr"),
        slow = el("td"),
        c = forensicCall(e.slowestId);
      if (c)
        slow.append(
          btn("Open slowest request", (event) =>
            openCall(c, event?.currentTarget),
          ),
        );
      row.append(
        el("td", e.method + " " + e.path),
        el("td", e.calls + " / " + e.timed),
        el("td", [e.average, e.min, e.p95, e.max].map(ms).join(" / ")),
        el("td", pretty(e.statuses)),
        slow,
      );
      table.append(row);
    }
    stats.append(table);
  });
  root.append(stats);
}
renderInvestigation();

globalThis.apiReportForensics = Object.freeze({
  renderPayload,
  classifyCall,
  retryComparison,
  differenceDisclosure,
});
