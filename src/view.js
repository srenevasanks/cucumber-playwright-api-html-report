"use strict";
const data = JSON.parse(document.getElementById("report-data").textContent),
  $ = (id) => document.getElementById(id);
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function btn(text, fn, cls) {
  const b = el("button", text, cls);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function pretty(v) {
  return typeof v === "string"
    ? v
    : (JSON.stringify(v, null, 2) ?? "Unavailable");
}
function endpoint(url) {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}
function chip(status) {
  return el("span", status, "status-chip " + status);
}
function ms(n) {
  return n === null ? "Unavailable" : n.toFixed(2) + " ms";
}
function sec(n) {
  return n === null ? "Unavailable" : (n / 1000).toFixed(3) + " s";
}
const features = new Map(data.features.map((f) => [f.id, f]));
const calls = data.scenarios.flatMap((s) =>
  s.attempts.flatMap((a) =>
    a.calls.map((c) => ({
      s,
      a,
      c,
      step: a.steps.find((st) => st.calls.some((call) => call.id === c.id)),
      f: features.get(s.featureId),
    })),
  ),
);
const failedStatus = (s) => s !== "PASSED" && s !== "SKIPPED";
const publicSpanFailure = (st) =>
  st.substeps?.some(
    (child) => child.status === "FAILED" || publicSpanFailure(child),
  );
const failedScenario = (s) =>
  s.attempts.some(
    (a) =>
      failedStatus(a.status) ||
      a.calls.some((c) => c.error) ||
      a.assertions.some((v) => !v.passed) ||
      a.steps.some(publicSpanFailure),
  );
const runFailures = data.runHooks.filter(
  (h) =>
    failedStatus(h.status) ||
    h.assertions.some((v) => !v.passed) ||
    h.calls.some((c) => c.error) ||
    publicSpanFailure(h),
);
let view = "dashboard",
  page = 0,
  returnFocus,
  returnScroll = 0,
  filtered = [];
$("reportTitle").textContent = data.title;
document.title = data.title;
$("executedTags").textContent =
  "Executed tags: " +
  (!data.execution || data.execution.expression === null
    ? "Unavailable (safe execution name used)"
    : data.execution.expression || "No tag filter");
$("run").textContent =
  (data.run.started === null
    ? "Start unavailable"
    : new Date(data.execution?.timestamp ?? data.run.started).toLocaleString(
        "en-GB",
        { timeZone: "Asia/Kolkata" },
      ) + " IST") +
  " · Run " +
  sec(data.run.duration);
$("project").textContent = [
  data.project,
  data.environment,
  "Generated " + new Date(data.generated).toLocaleString(),
]
  .filter(Boolean)
  .join(" · ");
$("runStatus").textContent = data.run.status;
$("runStatus").className = data.run.status === "PASSED" ? "good" : "bad";
const total = data.scenarios.length,
  passed = data.summary.outcomes.PASSED ?? 0,
  ratio = total ? (passed / total) * 100 : 0;
$("percent").textContent = ratio.toFixed(1) + "%";
$("ratio").setAttribute(
  "aria-label",
  passed + " of " + total + " scenarios passed",
);
const colors = {
  PASSED: "#22c55e",
  FAILED: "#ef4444",
  SKIPPED: "#94a3b8",
  PENDING: "#f59e0b",
  UNDEFINED: "#f97316",
  AMBIGUOUS: "#a855f7",
  UNKNOWN: "#64748b",
};
let offset = 0;
const gradients = [];
for (const [s, n] of Object.entries(data.summary.outcomes)) {
  const end = offset + (n / total) * 100;
  gradients.push((colors[s] ?? "#64748b") + " " + offset + "% " + end + "%");
  offset = end;
  const item = el("span"),
    dot = el("i", undefined, "dot");
  dot.style.background = colors[s] ?? "#64748b";
  item.append(dot, document.createTextNode(s.toLowerCase() + " " + n));
  $("legend").append(item);
}
$("ratio").style.background = gradients.length
  ? "conic-gradient(" + gradients.join(",") + ")"
  : "var(--track)";
$("scenarioTotal").textContent =
  total +
  " scenarios · " +
  data.summary.attempts +
  " attempts · " +
  data.scenarios.filter((s) => s.retried).length +
  " retried";
const allSteps = Object.values(data.summary.steps).reduce((a, b) => a + b, 0),
  allHooks = Object.values(data.summary.hooks).reduce((a, b) => a + b, 0),
  sumScenarios = data.scenarios.reduce(
    (n, s) => n + s.attempts.reduce((v, a) => v + a.duration, 0),
    0,
  );
for (const [key, value] of [
  ["Features / scenarios", data.features.length + " / " + total],
  ["Gherkin steps · all attempts", allSteps],
  [
    "Passed / failed Gherkin steps",
    (data.summary.steps.PASSED ?? 0) + " / " + (data.summary.steps.FAILED ?? 0),
  ],
  [
    "Other Gherkin step statuses",
    Object.entries(data.summary.steps)
      .filter(([s]) => !["PASSED", "FAILED"].includes(s))
      .map(([s, n]) => s.toLowerCase() + " " + n)
      .join(" · ") || "0",
  ],
  ["Hook results · all scopes", allHooks],
  [
    "API calls / throws",
    data.summary.calls + " / " + data.summary.transportErrors,
  ],
  ["Scenario durations · sum", sec(sumScenarios)],
  ["Run duration · wall time", sec(data.run.duration)],
  [
    "Attempts / additional retries",
    data.summary.attempts + " / " + (data.summary.attempts - total),
  ],
]) {
  const row = el("tr");
  row.append(el("td", key), el("td", value));
  $("metrics").append(row);
}
for (const [code, n] of Object.entries(data.summary.statuses)) {
  const row = el("tr");
  row.append(
    el(
      "td",
      code,
      code === "No response"
        ? "bad"
        : Number(code) >= 500
          ? "bad"
          : Number(code) >= 400
            ? "warn"
            : "good",
    ),
    el("td", n),
  );
  $("statusCounts").append(row);
}
if (!calls.length) {
  const row = el("tr");
  row.append(el("td", "No captured calls"), el("td", "0"));
  $("statusCounts").append(row);
}
$("transportCount").textContent =
  data.summary.transportErrors +
  " transport/request throws · " +
  calls.filter((x) => x.c.phase === "started").length +
  " pending calls. HTTP codes do not determine scenario outcomes.";
const performance = el("div", undefined, "performance-grid");
for (const [k, v] of Object.entries(data.summary.timings)) {
  const box = el("div", k);
  box.append(el("strong", k === "count" ? v : ms(v)));
  performance.append(box);
}
$("performance").append(performance);
const warnings = [
  ...data.warnings,
  ...data.scenarios.flatMap((s) =>
    s.attempts.flatMap((a) => a.warnings.map((w) => s.name + ": " + w)),
  ),
];
if (warnings.length) {
  const d = el("details");
  d.append(
    el("summary", warnings.length + " evidence / execution warnings"),
    el("pre", warnings.join("\n"), "code"),
  );
  $("warnings").append(d);
}
function field(parent, title, value) {
  if (value === undefined || value === null || value === "") return;
  const h = el("div", undefined, "field-header"),
    b = btn("Copy", () => copy(b, value), "copy");
  b.setAttribute("aria-label", "Copy " + title);
  h.append(el("h3", title), b);
  parent.append(h, el("pre", pretty(value), "code"));
}
const copyTimers = new WeakMap();
async function copy(button, value) {
  clearTimeout(copyTimers.get(button));
  button.removeAttribute("data-copy-result");
  const text = pretty(value),
    label = button.getAttribute("data-copy-label") || button.textContent;
  button.setAttribute("data-copy-label", label);
  let copied = false;
  try {
    if (!navigator.clipboard?.writeText)
      throw Error("Clipboard API unavailable");
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    const previous = document.activeElement,
      area = el("textarea");
    area.value = text;
    area.setAttribute("aria-label", "Copy fallback");
    area.style.cssText = "position:fixed;left:-9999px;top:0";
    ($("details").open ? $("dialogBody") : document.body).append(area);
    try {
      area.focus();
      area.select();
      copied = document.execCommand("copy") === true;
    } catch {
      copied = false;
    } finally {
      area.remove();
      previous?.focus({ preventScroll: true });
    }
  }
  button.textContent = copied ? "Copied" : "Copy failed";
  button.setAttribute("data-copy-result", copied ? "success" : "failure");
  button.title = copied
    ? "Copied to clipboard"
    : "Could not copy. Select the displayed content and copy it manually.";
  let feedback = $("copyFeedback");
  if (!feedback) {
    feedback = el("span", undefined, "body-state");
    feedback.id = "copyFeedback";
    feedback.setAttribute("role", "status");
  }
  ($("details").open ? $("dialogBody") : button.parentElement).append(feedback);
  feedback.textContent = copied
    ? "Copied"
    : "Copy failed. Select and copy the displayed content manually.";
  copyTimers.set(
    button,
    setTimeout(() => {
      if (button.isConnected) {
        button.textContent = label;
        addCopyIcon(button);
      }
      copyTimers.delete(button);
    }, 1500),
  );
}
function keyboardTabs(nav) {
  nav.addEventListener("keydown", (e) => {
    const tabs = [...nav.querySelectorAll("[role=tab]:not(:disabled)")],
      i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    let n;
    if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
    if (e.key === "ArrowLeft") n = (i + tabs.length - 1) % tabs.length;
    if (e.key === "Home") n = 0;
    if (e.key === "End") n = tabs.length - 1;
    if (n !== undefined) {
      e.preventDefault();
      tabs[n].click();
      tabs[n].focus();
    }
  });
}
keyboardTabs($("navigation"));
keyboardTabs($("detailTabs"));
function choices(id, items) {
  $(id).append(new Option("All", ""));
  for (const [value, label] of items) $(id).append(new Option(label, value));
}
choices(
  "featureFilter",
  data.features.map((f) => [f.id, f.name]),
);
choices(
  "scenarioFilter",
  data.scenarios.map((s) => [s.id, s.name]),
);
choices(
  "tagFilter",
  [...new Set(data.scenarios.flatMap((s) => s.tags))].sort().map((t) => [t, t]),
);
choices(
  "scenarioStatus",
  [
    ...new Set([
      "PASSED",
      "FAILED",
      "SKIPPED",
      "PENDING",
      "UNDEFINED",
      "AMBIGUOUS",
      "UNKNOWN",
      ...data.scenarios.map((s) => s.status),
    ]),
  ].map((s) => [s, s]),
);
choices(
  "httpFilter",
  Object.keys(data.summary.statuses).map((s) => [s, s]),
);
function matchScenario(s) {
  const q = $("search").value.toLowerCase(),
    feature = features.get(s.featureId);
  return (
    (!$("featureFilter").value || s.featureId === $("featureFilter").value) &&
    (!$("scenarioFilter").value || s.id === $("scenarioFilter").value) &&
    (!$("tagFilter").value || s.tags.includes($("tagFilter").value)) &&
    (!$("scenarioStatus").value || s.status === $("scenarioStatus").value) &&
    (!q ||
      [
        s.name,
        feature?.name,
        ...s.attempts.flatMap((a) => [
          ...a.steps.map((st) => st.text),
          ...a.calls.map((c) => c.url),
        ]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q))
  );
}
function categoryMatch(s) {
  const value = $("category").value,
    steps = s.attempts.flatMap((a) => a.steps);
  return (
    !value ||
    (value === "step" &&
      steps.some((st) => st.kind === "step" && failedStatus(st.status))) ||
    (value === "hook" &&
      steps.some((st) => st.kind === "hook" && failedStatus(st.status))) ||
    (value === "transport" &&
      s.attempts.some((a) => a.calls.some((c) => c.error))) ||
    (value === "no-http" &&
      s.attempts.some((a) => failedStatus(a.status) && !a.calls.length)) ||
    (value === "other" && !["PASSED", "FAILED", "SKIPPED"].includes(s.status))
  );
}
function navigate(name) {
  view = name;
  page = 0;
  for (const v of ["dashboard", "features", "scenarios", "failed"]) {
    $(v + "Nav").setAttribute("aria-selected", String(v === view));
    $(v + "Nav").tabIndex = v === view ? 0 : -1;
  }
  $("dashboardView").hidden = name !== "dashboard";
  $("contentView").hidden = name === "dashboard";
  render();
}
for (const name of ["dashboard", "features", "scenarios", "failed"])
  $(name + "Nav").onclick = () => navigate(name);
$("investigate").onclick = () => navigate("failed");
$("browseFeatures").onclick = () => navigate("features");
$("browseScenarios").onclick = () => navigate("scenarios");
for (const id of [
  "search",
  "featureFilter",
  "scenarioFilter",
  "tagFilter",
  "scenarioStatus",
  "httpFilter",
  "category",
])
  $(id).addEventListener("input", () => {
    page = 0;
    render();
  });
$("reset").onclick = () => {
  for (const id of [
    "search",
    "featureFilter",
    "scenarioFilter",
    "tagFilter",
    "scenarioStatus",
    "httpFilter",
    "category",
  ])
    $(id).value = "";
  page = 0;
  render();
};
$("prev").onclick = () => {
  page--;
  render();
};
$("next").onclick = () => {
  page++;
  render();
};
function render() {
  if (view === "dashboard") return;
  $("records").replaceChildren();
  $("sectionTitle").textContent = {
    features: "Features",
    scenarios: "Scenarios",
    failed: "Failure investigation",
  }[view];
  $("categoryLabel").hidden = view !== "failed";
  $("httpLabel").hidden = !["failed", "scenarios"].includes(view);
  $("statusLabel").hidden = view === "features";
  $("viewNote").textContent =
    view === "failed"
      ? "Observed failed attempts, requests, assertions and public SDK spans, including handled failures and retries that later passed. Native final outcomes remain unchanged."
      : "Only executed scenarios are counted. Expand a scenario to inspect ordered Given/When/Then steps, Background and Before/After hooks. Captured requests appear under their owning step or hook.";
  const http = $("httpFilter").value;
  if (view === "features")
    filtered = data.features
      .filter(
        (f) => !$("featureFilter").value || f.id === $("featureFilter").value,
      )
      .filter((f) =>
        data.scenarios.some((s) => s.featureId === f.id && matchScenario(s)),
      );
  else
    filtered = data.scenarios
      .filter(matchScenario)
      .filter(
        (s) => view !== "failed" || (failedScenario(s) && categoryMatch(s)),
      )
      .filter(
        (s) =>
          !http ||
          s.attempts.some((a) =>
            a.calls.some(
              (c) => String(c.response.status ?? "No response") === http,
            ),
          ),
      );
  page = Math.max(0, Math.min(page, Math.ceil(filtered.length / 100) - 1));
  $("resultCount").textContent =
    filtered.length +
    " matching " +
    (view === "features" ? "features" : "scenarios");
  const slice = filtered.slice(page * 100, page * 100 + 100);
  if (view === "features") for (const feature of slice) renderFeature(feature);
  else if (view === "scenarios")
    for (const scenario of slice) $("records").append(scenarioCard(scenario));
  else
    for (const id of [...new Set(slice.map((s) => s.featureId))])
      $("records").append(
        featureGroup(
          features.get(id),
          slice.filter((s) => s.featureId === id),
          view === "failed",
        ),
      );
  if (
    view === "failed" &&
    !$("search").value &&
    !$("featureFilter").value &&
    !$("scenarioFilter").value
  )
    for (const h of runFailures) {
      const d = el("div", undefined, "scope-error run-failure");
      d.append(
        el("strong", "Run hook: " + h.text + " · " + h.status),
        el("p", h.error ?? "Result incomplete"),
        runHookDetails(h),
      );
      $("records").prepend(d);
    }
  if (!filtered.length && !runFailures.length)
    $("records").append(el("p", "No matching records.", "empty"));
  $("page").textContent =
    "Page " +
    (page + 1) +
    " / " +
    Math.max(1, Math.ceil(filtered.length / 100));
  $("prev").disabled = page === 0;
  $("next").disabled = (page + 1) * 100 >= filtered.length;
}
function featureGroup(f, scenarios, failed = false) {
  const group = el("details", undefined, "feature-card feature-group"),
    summary = el("summary", undefined, "feature-button"),
    name = el("span");
  group.dataset.featureId = f?.id ?? "unavailable";
  name.append(
    el("small", "FEATURE", "feature-kicker"),
    el("strong", f?.name ?? "Feature unavailable"),
  );
  const visibleOutcomes = scenarios.reduce((counts, scenario) => {
    counts[scenario.status] = (counts[scenario.status] ?? 0) + 1;
    return counts;
  }, {});
  summary.append(
    name,
    el(
      "span",
      scenarios.length +
        " scenarios · " +
        Object.entries(visibleOutcomes)
          .map(([status, n]) => n + " " + status.toLowerCase())
          .join(" · "),
      "feature-counts",
    ),
  );
  const content = el("div", undefined, "feature-scenarios");
  for (const scenario of scenarios)
    content.append(scenarioCard(scenario, failed));
  group.append(summary, content);
  return group;
}
function renderFeature(f) {
  $("records").append(
    featureGroup(
      f,
      data.scenarios.filter((s) => s.featureId === f.id && matchScenario(s)),
    ),
  );
}
function attemptName(a) {
  return (
    "Attempt " +
    a.number +
    " · " +
    (a.number === 0 ? "Initial execution" : "Retry " + a.number)
  );
}
function recovered(s) {
  return (
    s.status === "PASSED" &&
    s.attempts.length > 1 &&
    s.attempts.slice(0, -1).some((a) => failedStatus(a.status))
  );
}
function finalLabel(s) {
  return recovered(s) ? "PASSED AFTER RETRY" : s.status;
}
function retryLabel(s) {
  return recovered(s)
    ? "Recovered after retry"
    : s.attempts.length > 1
      ? s.attempts.every((a) => a.status === "FAILED")
        ? "Failed on every attempt"
        : "Retried · " + s.attempts.length + " attempts"
      : s.status === "PASSED"
        ? "Passed on first attempt · Not retried"
        : "Not retried";
}
function scenarioCard(s, failed) {
  const box = el("details", undefined, "scenario-card"),
    summary = el("summary", undefined, "scenario-summary"),
    identity = el("span", undefined, "identity");
  box.dataset.scenarioId = s.id;
  box.dataset.status = s.status;
  box.dataset.recovered = String(recovered(s));
  identity.append(
    el("strong", "Scenario: " + s.name),
    el(
      "small",
      (features.get(s.featureId)?.name ?? "Feature unavailable") +
        (s.rule ? " › Rule: " + s.rule : "") +
        " · " +
        s.file +
        ":" +
        (s.line ?? "?") +
        " · " +
        s.tags.join(" "),
    ),
  );
  summary.append(
    identity,
    el(
      "span",
      "Final: " + finalLabel(s),
      "status-chip final-status " + s.status,
    ),
    el("span", retryLabel(s), "retry-label"),
  );
  box.append(summary);
  let built = false;
  box.addEventListener("toggle", () => {
    if (box.open && !built) {
      built = true;
      const p = el("div", undefined, "scenario-content");
      scenarioDetails(p, s, failed);
      box.append(p);
    }
  });
  return box;
}
function scenarioDetails(parent, s, failed = false) {
  parent.replaceChildren();
  if (s.description) parent.append(el("p", s.description, "body-state"));
  if (s.outline)
    parent.append(
      el(
        "p",
        "Scenario Outline: " +
          s.outline +
          " · Executed example: " +
          pretty(s.example),
        "scope-note",
      ),
    );
  const label = el("label", "Attempt ", "attempt-select"),
    select = el("select");
  select.setAttribute("aria-label", "Scenario attempt");
  for (const a of s.attempts)
    select.append(
      new Option(
        attemptName(a) + " · " + a.status + " · " + sec(a.duration),
        a.id,
      ),
    );
  const chosen = failed
    ? [...s.attempts].reverse().find((a) => failedStatus(a.status))
    : s.attempts.at(-1);
  select.value = (chosen ?? s.attempts.at(-1)).id;
  label.append(select);
  label.hidden = s.attempts.length === 1;
  const history = el("div", undefined, "attempt-history");
  history.setAttribute("aria-label", "Whole-scenario attempt history");
  history.hidden = s.attempts.length === 1;
  const content = el("div", undefined, "attempt-content");
  const attemptDetails = el("details", undefined, "attempt-details"),
    attemptSummary = el("summary", "Attempt details", "attempt-summary");
  attemptDetails.append(attemptSummary, content);
  parent.append(
    el(
      "p",
      "Final: " + finalLabel(s) + " · " + retryLabel(s),
      "scenario-final",
    ),
    history,
    label,
    ...(s.attempts.length > 1 ? [attemptDetails] : [content]),
  );
  const attemptButtons = s.attempts.map((a) => {
    const b = btn(
      "",
      () => {
        select.value = a.id;
        fill();
        attemptDetails.open = true;
      },
      "attempt-button",
    );
    b.dataset.attemptId = a.id;
    b.dataset.status = a.status;
    b.append(
      el("strong", attemptName(a)),
      chip(a.status),
      el("small", sec(a.duration) + " · " + a.calls.length + " API calls"),
    );
    b.setAttribute("aria-pressed", "false");
    history.append(b);
    return b;
  });
  const fill = () => {
    const a = s.attempts.find((a) => a.id === select.value);
    content.dataset.attemptId = a.id;
    attemptSummary.textContent =
      attemptName(a) + " — " + a.status + " · " + sec(a.duration);
    for (const b of attemptButtons)
      b.setAttribute("aria-pressed", String(b.dataset.attemptId === a.id));
    content.replaceChildren(
      el(
        "p",
        attemptName(a) +
          " — " +
          a.status +
          " · Worker " +
          a.worker +
          " · Whole scenario · " +
          sec(a.duration) +
          (a.complete ? "" : " · INCOMPLETE"),
        "body-state",
      ),
    );
    if (a.nativeStatus)
      content.append(
        el(
          "p",
          "Public native attempt outcome: " + a.nativeStatus,
          "scope-note",
        ),
      );
    if (a.warnings.length)
      content.append(el("p", a.warnings.join(" · "), "scope-note"));
    for (const step of a.steps) content.append(stepDetails(s, a, step));
    const unscoped = a.calls.filter(
      (c) => !a.steps.some((st) => st.calls.some((x) => x.id === c.id)),
    );
    if (unscoped.length) {
      content.append(
        el("h3", "Scenario-level calls · step relationship unavailable"),
      );
      for (const c of unscoped) content.append(callLink(s, a, c));
    }
  };
  if (s.attempts.length > 1) parent.append(retryComparison(s));
  select.onchange = () => {
    fill();
    attemptDetails.open = true;
  };
  fill();
}
function callLink(s, a, c) {
  const owner = a.steps.find((st) => st.calls.some((x) => x.id === c.id));
  const b = btn(
    "#" +
      c.order +
      " " +
      c.method +
      " " +
      endpoint(c.url) +
      " · HTTP " +
      (c.response.status ?? "no response") +
      " · " +
      ms(c.elapsed),
    () => openCall({ s, a, c, step: owner, f: features.get(s.featureId) }, b),
    "call-link",
  );
  b.dataset.callId = c.id;
  b.dataset.attemptId = a.id;
  b.dataset.ownerStepId = owner?.id ?? "";

  return b;
}
function stepDetails(s, a, st) {
  const d = el("details", undefined, "execution-step");
  d.open = false;
  d.dataset.status = st.status;
  d.dataset.stepId = st.id;
  d.dataset.attemptId = a.id;
  d.dataset.kind = st.kind;
  d.dataset.phase = st.phase;
  const summary = el("summary");
  summary.append(
    chip(st.status),
    el("span", (st.keyword || "") + st.text),
    el(
      "span",
      (st.kind === "hook"
        ? ({ BEFORE_TEST_CASE: "Before hook", AFTER_TEST_CASE: "After hook" }[
            st.phase
          ] ?? st.phase.replaceAll("_", " "))
        : st.phase.replaceAll("_", " ")) +
        " · " +
        ms(st.duration) +
        "",
      "phase-chip",
    ),
  );
  if (st.calls.length)
    summary.append(el("span", "API ×" + st.calls.length, "api-indicator"));
  d.append(summary);
  const p = el("div", undefined, "step-content");
  if (st.substeps?.length) {
    const spans = el("details", undefined, "native-substeps");
    spans.append(
      el(
        "summary",
        "Public SDK assertion and operation spans (" + st.substeps.length + ")",
      ),
    );
    spans.addEventListener("toggle", () => {
      if (!spans.open || spans.dataset.loaded) return;
      spans.dataset.loaded = "true";
      spans.append(
        el(
          "p",
          "Public runner spans preserve actual nested outcomes. API call counts are not duplicated. Unsupported assertion operands remain unavailable; captured values stay with their directly recorded owner.",
          "scope-note",
        ),
      );
      for (const child of st.substeps) spans.append(stepDetails(s, a, child));
    });
    p.append(spans);
  }
  if (st.error) p.append(el("div", st.error, "scope-error"));
  if (st.status === "SKIPPED") {
    p.append(
      el(
        "p",
        "Skip reason: " + (st.skipReason || "Reason not provided"),
        "skip-reason scope-note",
      ),
    );
    if (st.skipContext)
      p.append(el("p", st.skipContext, "skip-context definition"));
  }
  if (st.calls.length) {
    const requests = el("div", undefined, "step-requests");
    requests.append(el("strong", "Captured API calls · " + st.calls.length));
    for (const c of st.calls) requests.append(callLink(s, a, c));
    p.append(requests);
  }
  if (st.sourceFile)
    p.append(
      el(
        "p",
        "Definition: " +
          st.sourceFile +
          ":" +
          (st.sourceLine ?? "?") +
          (st.line ? " · feature line " + st.line : ""),
        "definition",
      ),
    );
  if (st.semantic)
    p.append(el("p", "Semantic keyword: " + st.semantic, "definition"));
  if (st.argument) field(p, "Step argument (sanitized)", st.argument);
  for (const assertion of st.assertions) {
    p.append(
      el(
        "div",
        assertion.description +
          " · " +
          (assertion.passed ? "PASSED" : "FAILED") +
          " · Expected: " +
          pretty(assertion.expected) +
          " · Received: " +
          pretty(assertion.actual),
        "assertion-evidence " + (assertion.passed ? "passed" : "failed"),
      ),
    );
    if (assertion.callId) {
      const owner = a.steps.find((step) =>
        step.calls.some((call) => call.id === assertion.callId),
      );
      if (owner && owner.id !== st.id)
        p.append(
          el(
            "p",
            "Explicit response link · Request executed in: " +
              (owner.keyword || "") +
              owner.text,
            "definition assertion-source",
          ),
        );
    }
  }
  for (const item of st.attachments) {
    p.append(el("p", item.type + " · " + item.state, "body-state"));
    if (item.image) {
      const image = el("img");
      image.src = item.image;
      image.alt = "Explicitly attached Cucumber screenshot";
      image.className = "body-image";
      p.append(image);
    }
    if (item.externalName) {
      const link = el("a", item.externalName);
      link.href = encodeURIComponent(item.externalName);
      link.setAttribute("download", "");
      p.append(link);
    }
    if (item.text !== undefined) field(p, "Attachment content", item.text);
  }
  if (!st.calls.length && !st.assertions.length && !st.error)
    p.append(
      el(
        "p",
        st.status === "SKIPPED"
          ? "No API calls executed in this skipped step."
          : "No recorded API evidence or failure in this execution step.",
        "body-state",
      ),
    );
  d.append(p);
  return d;
}
function detailTab(name) {
  $("dialogBody").scrollTop = 0;
  for (const id of ["request", "response", "assertions"]) {
    $(id + "Panel").hidden = id !== name;
    $(id + "Tab").setAttribute("aria-selected", String(id === name));
    $(id + "Tab").tabIndex = id === name ? 0 : -1;
  }
}
for (const id of ["request", "response", "assertions"])
  $(id + "Tab").onclick = () => detailTab(id);
function addCopyIcon(button) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("aria-hidden", "true");
  const rect = document.createElementNS(svg.namespaceURI, "rect");
  for (const [k, v] of Object.entries({
    x: 9,
    y: 9,
    width: 13,
    height: 13,
    rx: 2,
    ry: 2,
  }))
    rect.setAttribute(k, String(v));
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute(
    "d",
    "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  );
  svg.append(rect, path);
  button.prepend(svg);
}
function openCall(x, source) {
  const header = $("dialogHeader");
  header.replaceChildren();
  const top = el("div", undefined, "modal-heading"),
    title = el("h2", "Request Details");
  title.id = "dialogTitle";
  const close = btn("×", () => $("details").close(), "close");
  close.setAttribute("aria-label", "Close Request Details");
  top.append(title, close);
  header.append(top);
  const linked = x.a.assertions.filter((a) => a.callId === x.c.id),
    failed = linked.filter((a) => !a.passed),
    alert = $("dialogAlert");
  alert.replaceChildren();
  alert.hidden = true;
  if (failed.length) {
    alert.append(
      el("strong", "Explicit assertion-to-response association"),
      el(
        "div",
        failed
          .map(
            (a) =>
              a.description +
              " · Expected: " +
              pretty(a.expected) +
              " · Received: " +
              pretty(a.actual),
          )
          .join("\n"),
        "error-comparison",
      ),
    );
  } else if (x.c.error) {
    alert.append(
      el("strong", "Request threw · no returned HTTP response"),
      el("div", x.c.error),
    );
  } else if (x.step?.error) {
    alert.append(
      el("strong", "Related step/hook failure · shared context"),
      el("div", x.step.error),
    );
  }
  const request = $("requestPanel");
  request.replaceChildren();
  let curl = buildCurl(x.c);
  const curlShell = el("select");
  curlShell.setAttribute("aria-label", "cURL shell");
  curlShell.append(
    new Option("POSIX shell (bash/zsh)", "posix"),
    new Option("PowerShell (curl.exe)", "powershell"),
  );
  const curlButton = btn(
    "Copy as cURL",
    () => copy(curlButton, curl.command),
    "copy-btn curl-btn",
  );
  curlButton.id = "copyCurl";
  addCopyIcon(curlButton);
  curlButton.disabled = !curl.command;
  request.append(curlShell, curlButton);
  curlShell.onchange = () => {
    curl = buildCurl(x.c, curlShell.value);
  };
  if (curl.warnings.length)
    request.append(
      el("p", "cURL note: " + curl.warnings.join("; ") + ".", "curl-warning"),
    );
  const section = (parent, label, value, copyable = false, emptyText = "") => {
    parent.append(el("h3", label));
    if (emptyText) {
      parent.append(el("p", emptyText, "body-state empty-section"));
      return;
    }
    const pre = el(
      "pre",
      typeof value === "string" ? value : pretty(value),
      "code",
    );
    if (copyable) {
      const wrap = el("div", undefined, "pre-wrapper"),
        button = btn("Copy", () => copy(button, value), "copy-btn");
      button.setAttribute("aria-label", "Copy " + label);
      addCopyIcon(button);
      wrap.append(button, pre);
      parent.append(wrap);
    } else parent.append(pre);
  };
  const headerText = (value) =>
    value && typeof value === "object"
      ? Object.entries(value)
          .map(([name, v]) => name + ": " + v)
          .join("\n") || ""
      : String(value ?? "Unavailable");
  const requestName =
    x.c.name ||
    x.c.method +
      " " +
      (() => {
        try {
          return new URL(x.c.url).pathname;
        } catch {
          return x.c.url.split("?")[0];
        }
      })();
  section(request, "API Name", requestName);
  section(request, "Endpoint", x.c.url);
  section(request, "Method", x.c.method);
  const identifierHeaders = (h) =>
    h && typeof h === "object"
      ? Object.fromEntries(
          Object.entries(h).filter(([name]) =>
            /request.?id|correlation|traceparent|tracestate|trace.?id|x-b3/i.test(
              name,
            ),
          ),
        )
      : {};
  section(
    request,
    "Observed request / trace / correlation identifiers",
    {
      reporterCaptureId: x.c.id,
      request: identifierHeaders(x.c.request.headers),
      response: identifierHeaders(x.c.response.headers),
    },
    true,
  );
  section(request, "Execution context", {
    captureId: x.c.id,
    scenario: x.s.name,
    attempt: x.a.number,
    step: x.step?.text ?? "No named-step association",
    started: x.c.started ? new Date(x.c.started).toISOString() : "Unavailable",
    completed: x.c.completed
      ? new Date(x.c.completed).toISOString()
      : "Unavailable",
    requestSource: x.c.request.source,
    options: x.c.request.options,
    warnings: x.c.request.warnings ?? [],
  });
  section(request, "Query parameters", x.c.query, true);
  const reqHeaders = x.c.request.headers;
  section(
    request,
    "Headers",
    headerText(reqHeaders),
    true,
    typeof reqHeaders !== "object" || !reqHeaders
      ? "Request headers not captured"
      : Object.keys(reqHeaders).length === 0
        ? "No request headers"
        : "",
  );
  const renderBody = (parent, value, isRequest) =>
    renderPayload(parent, value, section, isRequest);
  renderBody(request, x.c.request.body, true);
  const response = $("responsePanel");
  response.replaceChildren();
  section(
    response,
    "Latency",
    x.c.elapsed === null ? "Unavailable" : x.c.elapsed.toFixed(2) + " ms",
  );
  section(
    response,
    "Status",
    x.c.response.status === null
      ? "No HTTP response"
      : String(x.c.response.status),
  );
  const resHeaders = x.c.response.headers;
  section(
    response,
    "Headers",
    headerText(resHeaders),
    true,
    typeof resHeaders !== "object" || !resHeaders
      ? "Response headers not captured"
      : Object.keys(resHeaders).length === 0
        ? "No response headers"
        : "",
  );
  section(response, "Returned response URL", x.c.response.url ?? "Unavailable");
  if (x.c.response.headersArray)
    section(
      response,
      "Response header entries (duplicates preserved)",
      x.c.response.headersArray,
      true,
    );
  section(response, "Failure classification", classifyCall(x));
  renderBody(response, x.c.response.body, false);
  const assertions = $("assertionsPanel");
  assertions.replaceChildren();
  if (linked.length) {
    const wrap = el("div", undefined, "assertions-scroll"),
      table = el("table", undefined, "assertion-table"),
      head = el("thead"),
      row = el("tr"),
      rows = el("tbody");
    for (const title of ["Validation / path", "Expected", "Actual", "Result"])
      row.append(el("th", title));
    head.append(row);
    table.append(head, rows);
    wrap.append(table);
    assertions.append(wrap);
    for (const a of linked) {
      const owner = x.a.steps.find((step) =>
        step.assertions.some((v) => v.id === a.id),
      );
      const tr = el("tr"),
        name = el("td"),
        expected = el("td"),
        actual = el("td"),
        result = el("td");
      tr.dataset.assertionId = a.id;
      name.append(el("strong", a.description));
      if (a.subject && a.subject !== "unspecified")
        name.append(el("small", a.subject, "assertion-path"));
      expected.append(el("pre", pretty(a.expected)));
      actual.append(el("pre", pretty(a.actual)));
      result.append(
        el(
          "span",
          a.passed ? "PASS" : "FAIL",
          "status-chip " + (a.passed ? "PASSED" : "FAILED"),
        ),
      );
      name.append(
        el(
          "small",
          "Source step: " +
            (owner ? (owner.keyword || "") + owner.text : "Unavailable"),
          "assertion-path",
        ),
      );
      if (!a.passed && owner?.error)
        name.append(
          el(
            "pre",
            "Cucumber source step failure: " + owner.error,
            "assertion-step-error",
          ),
        );
      name.append(differenceDisclosure(a.expected, a.actual));
      tr.append(name, expected, actual, result);
      rows.append(tr);
    }
  } else
    assertions.append(
      el("p", "No assertions recorded for this request.", "body-state"),
    );
  detailTab("request");
  if (!$("details").open) {
    returnFocus = source ?? document.activeElement;
    returnScroll = window.scrollY;
    document.body.style.overflow = "hidden";
    $("details").showModal();
  }
  $("dialogBody").scrollTop = 0;
  close.focus({ preventScroll: true });
}
let backdropPointer = false;
$("details").addEventListener("pointerdown", (event) => {
  const rect = $("details").getBoundingClientRect();
  backdropPointer =
    event.target === $("details") &&
    (event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom);
});
$("details").addEventListener("click", (event) => {
  const rect = $("details").getBoundingClientRect();
  if (
    backdropPointer &&
    event.target === $("details") &&
    (event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom)
  )
    $("details").close();
  backdropPointer = false;
});
$("details").addEventListener("close", () => {
  document.body.style.overflow = "";
  returnFocus?.focus({ preventScroll: true });
  window.scrollTo(0, returnScroll);
});
const themeKey = "cucumber-playwright-api-html-report.theme";
function applyTheme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  document.body.classList.toggle("dark", dark);
  $("theme").setAttribute("aria-pressed", String(dark));
  $("theme").setAttribute(
    "aria-label",
    dark
      ? "Dark theme active. Switch to light theme"
      : "Light theme active. Switch to dark theme",
  );
  $("theme").title = dark ? "Switch to light theme" : "Switch to dark theme";
}
let savedTheme;
try {
  savedTheme = localStorage.getItem(themeKey);
} catch {
  /* Storage can be unavailable for local files. */
}
applyTheme(
  savedTheme === "dark" ||
    (savedTheme !== "light" &&
      matchMedia("(prefers-color-scheme: dark)").matches),
);
$("theme").onclick = () => {
  document.documentElement.classList.add("theme-ready");
  const dark = !document.body.classList.contains("dark");
  applyTheme(dark);
  try {
    localStorage.setItem(themeKey, dark ? "dark" : "light");
  } catch {
    /* The control remains usable without persistence. */
  }
};
function runHookDetails(hook) {
  return stepDetails(
    { id: hook.id, name: hook.text, featureId: "run-scope", attempts: [] },
    {
      id: hook.id,
      number: 0,
      steps: [hook],
      calls: hook.calls,
      assertions: hook.assertions,
    },
    hook,
  );
}
for (const hook of data.runHooks) {
  const box = el("div", undefined, "scope-note");
  box.append(
    chip(hook.status),
    el(
      "span",
      " " + hook.phase + " · " + hook.text + " · " + ms(hook.duration),
    ),
  );
  if (hook.error) box.append(el("p", hook.error));
  if (hook.calls.length || hook.assertions.length) {
    box.append(runHookDetails(hook));
  }
  $("runHooks").append(box);
}
if (!data.runHooks.length)
  $("runHooks").append(el("p", "No run hook results reported.", "body-state"));
