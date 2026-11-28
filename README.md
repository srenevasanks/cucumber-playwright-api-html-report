# Cucumber Playwright API HTML Report

A Cucumber-first, offline investigation report. Scenario outcomes come from Cucumber Messages, not HTTP status codes. Features, Rules, Background steps, outline example rows, hooks, retries and API evidence retain their own identities. A scenario can pass with HTTP 404 or fail after HTTP 200.

**Published on [npm](https://www.npmjs.com/package/cucumber-playwright-api-html-report).** Source, release notes and verification workflows are hosted in the public [GitHub repository](https://github.com/srenevasanks/cucumber-playwright-api-html-report). Supported and tested: Cucumber.js **13.3.0**, Messages **34.2.1**, Playwright **1.65.1**, TypeScript **6.0.3**, Node **24.11.1**, Windows x64, Ubuntu 24.04 under WSL2 using native Linux Node, and genuine GitHub-hosted macOS arm64 (`macos-latest`, Darwin 25.6.0); Chrome/Chromium offline UI and native clipboard checks passed. Peer ranges are intentionally narrow. The implementation is ESM, with explicit CommonJS setup/runtime bridges on Node 24.11+. Both CommonJS and ESM Cucumber support files are tested. No native Playwright Test or playwright-bdd adapter is claimed.

## Quick start: install from npm

This package is for **Cucumber.js + Playwright API automation** projects using the documented Node.js, Cucumber.js and Playwright versions. It supports supported JavaScript and TypeScript framework structures; see the compatibility boundaries below.

```bash
npm install --save-dev cucumber-playwright-api-html-report
npx cucumber-playwright-api-html-report setup --dry-run
npx cucumber-playwright-api-html-report setup
npx cucumber-js --tags "@regression"
```

The dry run previews the integration. Run setup to review and approve reversible changes to existing framework configuration/imports automatically; **no manual edits to feature files, steps, hooks, assertions or API clients are required**. Installing the package itself does not rewrite your framework. Run `npx cucumber-playwright-api-html-report rollback` to preview a safe restoration.

**One Cucumber execution creates one self-contained HTML report** in `reports/`. Different executions can have separate timestamped historical reports; scenarios, steps, hooks, API requests/responses and available assertion evidence from the same execution belong in the same report.

The published package page is [cucumber-playwright-api-html-report](https://www.npmjs.com/package/cucumber-playwright-api-html-report). The repository is [public on GitHub](https://github.com/srenevasanks/cucumber-playwright-api-html-report). The setup supports the exact tested versions and patterns described below; it does not claim every Playwright or assertion variant.

## Maintaining and publishing future versions

The public npm package is already published. Maintainers should update `package.json` and `package-lock.json` together, validate the full suite, and publish a **new** semver version; previously published npm versions cannot be republished. GitHub Actions publishing uses the protected `npm-publish` environment and an explicit approval/authorization. After publication, use the separate npm verification workflow for a fresh install. Replace any temporary 2FA-bypass publishing token with npm Trusted Publishing when available, and revoke unused tokens.

## Install from a local tarball (development only)

### Automatic setup (recommended)

For offline development and tarball verification, install the locally packed artifact in an existing project before running:

```powershell
npx cucumber-playwright-api-html-report setup --dry-run
npx cucumber-playwright-api-html-report setup
npx cucumber-js --tags "@regression"
```

Setup discovers literal Playwright imports in JavaScript/TypeScript source files,
shows the exact proposed edits, asks for approval, saves byte-for-byte backups,
and applies the integration itself. No manual client, hook, step or assertion
editing is required. Nothing is modified by npm install. For an already reviewed
noninteractive plan, `setup --yes` explicitly authorizes application. Repeating
setup is idempotent. `setup --config path/to/cucumber.mjs` selects a nonstandard
config file. TypeScript is a declared runtime dependency of the setup tool; JavaScript consumers do not need to add it themselves. Source paths, Windows/POSIX separators and module extensions are
handled with Node path/URL APIs, not development-machine paths.

The generated integration replaces supported module specifiers with this
package's public adapters for `playwright`, `playwright-core`, or
`@playwright/test`. A detected custom World registration is forwarded through
an adapter that preserves the original constructed instance and retains Cucumber's public attachment/capture options without overwriting World fields. Context factories,
API options, request arguments, response objects and business logic
remain unchanged. Setup also wraps supported existing assertions automatically; original operands and assertion functions still execute once. No installed third-party files or private Playwright fields
are patched. Source import edits are intentional and reviewable; this is
**zero manual integration**, not a claim of zero file changes.

A generated Cucumber config wrapper retains the original config alongside it
and loads the package bootstrap before support files. The existing TypeScript
`npm run build` is run automatically when a recognized tsc build is present;
otherwise existing source-loader settings remain unchanged. Configuration is
validated through Cucumber's public API. Original object, string and argv-array
profiles, named ESM exports, dynamic default configuration functions, CLI tags, multiple selected profiles, retries and workers are retained
using the version-checked Cucumber 13.3 parser/merge already used for filename
identity. This parser access is pinned to 13.3.x and never modifies Cucumber.

Capture is bound to Cucumber's exported async-scoped World and native attachment
IDs. Each scenario/attempt owns its recorder; shared clients and concurrent
requests use the current World rather than a latest-request heuristic. Public
`APIRequestContext` methods are forwarded unchanged through package-owned
proxies. Scenario Before/After API calls retain their hook scope. The bootstrap
uses two internal lifecycle operations per attempt. The viewer excludes only hooks with the package bootstrap source URI, exact name and hook type. Native Messages retain those operations; displayed hook counts include the executed project hooks only. Genuine hooks with the same name remain visible, and native attempt outcomes remain authoritative.

Automatic capture settings travel through a per-process runtime file in the ignored `.cucumber-api-report/` directory, not through application World parameters or environment variables. Parallel workers read the same process-scoped settings; the coordinator removes the file after report finalization. Setup validation also removes its temporary settings. POSIX files use mode 0600; Windows uses the project ACL. Abrupt process termination can leave this private settings file for later local cleanup. Application parameters remain byte-for-byte equivalent to the original Cucumber configuration.

### Automatic assertion evidence

Setup recognizes imported/required Node assert equality methods (equal/strictEqual/deepEqual/deepStrictEqual and their negative variants, including named aliases), plus imported Playwright expect toBe/toEqual/toStrictEqual and .not variants. It rewrites those existing calls through a package helper, preserving their real actual/expected operands, original assertion implementation, result and thrown error. It never infers an assertion from a passing step. An older managed setup can be upgraded by running setup again: new changes are previewed, approved, backed up and included in rollback. No consumer edit is required.

Direct response status(), json(), headers(), ok() and statusText() expressions establish response identity. JSON objects/arrays read by setup-managed code retain weak identity provenance, including nested object aliases, so assertions in later steps link to the original call, even if other calls occurred in between. No latest-request guessing is used. Unlinked assertions remain at their actual step. Dynamic simple identifier keys are recorded with their evaluated path; complex expressions, destructured primitive aliases, computed assertion factories, arbitrary libraries and unsupported matchers have no invented response link. Awaited expected operands and awaited custom message arguments are left to native Cucumber reporting. Native failures remain visible. Automatic capture is scoped to the active scenario/attempt, including hooks and workers.

Ordinary JSON strings and non-sensitive headers/query values are readable by default. Password/token/secret/API-key/access/session/cookie fields and configured secret values remain redacted in requests, responses, assertions and cURL. Sensitive assertion paths redact both operands and their native failure detail. Unknown opaque secrets under ordinary names still require secretValues/sensitiveKeys configuration. Raw text remains opt-in, and binary/depth/size limits remain enforced.

Credentials observed in sensitive fields of real JSON are retained only in a bounded per-scenario memory set (up to 256 strings/64 KiB, 4 KiB per string, existing depth/item limits). Reused primitive assertion aliases are redacted by value even when no response identity can be established; they remain step-level evidence rather than receiving a guessed request link. Original payloads, assertions and configured options are not changed. Short credential values are matched exactly to avoid redacting ordinary words. Values outside bounded observations and unknown opaque secrets still require explicit safety configuration.

### Approval, privacy and rollback

`setup --diagnostic-errors` additionally proposes showing sanitized native
Cucumber errors. This is opt-in because arbitrary assertion messages can contain
sensitive application data. Passing steps are not turned into invented JSONPath,
expected/actual or request-linked assertion records. Native errors stay at their
actual step unless an explicit existing response association establishes more.
Body limits, sensitive-field redaction and conservative text-body policy remain
in force. User-reviewed `formatOptions.apiReport` and CLI overrides can select
existing safety options without adding test logging or helper calls.

`npx cucumber-playwright-api-html-report rollback` previews restoration and asks
for approval; `rollback --yes` is its noninteractive equivalent. Backups live
under `.cucumber-api-report/`; setup adds ignore rules for those backups and
the generated original-config copy. POSIX backup files use restrictive modes;
Windows inherits the project directory's ACLs. Rollback refuses to overwrite
files edited since setup. Backups are retained after rollback. Build/config
validation failures restore the original source/configuration.

### Tested scope and explicit boundaries

Automatic setup covers normal literal imports/requires/dynamic imports and
re-exports within the selected project: JS .js/.mjs/.cjs and TS .ts/.mts/.cts,
CJS/ESM, custom Worlds, direct calls, local reusable service/client classes,
module-shared contexts, multiple contexts/features, object/string/argv profiles,
scenario hooks, retries and Cucumber parallel workers. Capture is scoped to
Playwright's standalone `request.newContext` contexts created through these
adapters. Arbitrary HTTP libraries are not treated as Playwright.

Await API operations inside their Cucumber step/hook. HTTP started in module
initializers, World constructors, BeforeAll/AfterAll or detached background tasks
has no reliable active scenario/step attachment scope; it is not assigned to an
unrelated scenario. Calls without an active World emit a bounded diagnostic.
Browser-created `browserContext.request`, computed/opaque module loading,
request factories hidden in untouched third-party packages, frozen custom World
instances and unusual custom builds/loaders
require additional compatibility review; they are not claimed as automatically
supported. Setup fails closed when it cannot find supported imports. Run setup
in the automation package root; symlinked and nested independent packages are
not rewritten.

Windows and Ubuntu 24.04 WSL2 (native Linux Node, Linux filesystem) installation, setup, API execution, HTML generation, idempotence and exact source rollback have been verified. macOS arm64 installation, build/tests, actual tarball installation, seven-scenario execution, 20 API calls, 24 assertions, redaction, native cURL clipboard checks, idempotence and exact rollback passed on a genuine GitHub-hosted macos-latest runner. The repeatable workflow is `.github/workflows/macos-verification.yml` and can be run manually from Actions. WSL2 does not establish compatibility with every Linux distribution. Offline Chrome/Chromium UI and native clipboard checks passed on Windows and macOS. No universal interception or cross-platform-success claim is made.

### Local installation

```powershell
npm init -y
npm pkg set type=module
npm install -D @cucumber/cucumber@13.3.0 playwright@1.65.1 typescript@6.0.3 @types/node@24 "<absolute-path>/cucumber-playwright-api-html-report-1.0.0.tgz"
```

API-only projects do not need a browser download. Playwright is an optional peer for scenario-only reporting. In that case install Cucumber and the tarball, omit the capture helper, and keep your existing steps.

## Formatter configuration

Create `cucumber.mjs` (ESM configuration has a flat default export in this verified Cucumber version):

```js
import { reportConfiguration } from "cucumber-playwright-api-html-report/output";

export default reportConfiguration({
  paths: ["features/*.feature"],
  import: ["compiled/*.js"],
  format: ["summary"],
  formatOptions: {
    apiReport: {
      project: "API automation",
      environment: "Local",
      safeBodyKeys: ["status", "value", "name"],
    },
  },
  publish: false,
});
```

This configuration adapter keeps feature files, steps, and selection unchanged. Each execution creates one self-contained current HTML under `reports/`; older execution HTML files are archived outside that review directory in `report-history/`. The formatter subscribes to Cucumber Messages and runs once during cleanup; Cucumber retains its real exit status. Existing explicitly configured formatter streams remain supported for testing and custom consumers. Tag-based managed naming needs the configuration adapter or explicit `effectiveTagExpression` supplied by the caller; the formatter API does not expose resolved runner options.

## Direct APIRequestContext integration

Create one recorder per World. Pass the bound public `World.attach` function and wrap the existing context once:

```ts
import { Before, After, World, setWorldConstructor } from "@cucumber/cucumber";
import { request, type APIRequestContext, type APIResponse } from "playwright";
import {
  createCapture,
  type EvidenceRecorder,
} from "cucumber-playwright-api-html-report/capture";

export class ApiWorld extends World {
  raw!: APIRequestContext;
  api!: APIRequestContext;
  evidence!: EvidenceRecorder;
  response?: APIResponse;
}
setWorldConstructor(ApiWorld);

Before(async function (this: ApiWorld) {
  this.raw = await request.newContext({ baseURL: process.env.API_URL });
  this.evidence = createCapture({
    attach: this.attach.bind(this),
    options: { safeBodyKeys: ["status", "value", "name"] },
  });
  this.api = this.evidence.instrument(this.raw);
});

After(async function (this: ApiWorld) {
  await this.api.dispose(); // forwards to the existing context
});
```

Use `this.api.get/post/put/patch/delete/head/fetch` in steps and scenario hooks. Every request is sent exactly once with the original arguments/options. The original response and thrown object are preserved. Other context members stay bound to the original receiver. Await your operations inside the originating step or hook; do not keep a World recorder in global mutable state.

Compile TypeScript with NodeNext, `types: ['node']`, and an output directory matching the config's `import` glob. The delivered TypeScript demonstration and clean-consumer project are complete runnable examples; their configs were executed rather than inferred.

## Existing shared API client

Wrap your existing send callback instead of wrapping its context:

```ts
import type { APIRequestContext } from "playwright";
import type { EvidenceRecorder } from "cucumber-playwright-api-html-report/capture";

export class ApiClient {
  constructor(
    private raw: APIRequestContext,
    private evidence: EvidenceRecorder,
  ) {}
  send(method: string, url: string, data?: unknown) {
    const options = { method, data };
    return this.evidence.capture({ method, url, options }, () =>
      this.raw.fetch(url, options),
    );
  }
}
```

Instrument the client **or** the context once. Doing both creates two evidence records for the same request. Context defaults, wire headers, generated boundaries and network retry details are not observable and are labeled unavailable. A redirected call records the final returned response; disabled redirects record the returned 3xx. A transport or `failOnStatusCode` throw has no returned `APIResponse`; no status or body is reconstructed from its error string. Raw request error text is omitted. Capture adds local diagnostics overhead; measured request elapsed excludes body reads/attachment writes, while Cucumber step durations include that overhead.

## Explicit assertions across steps

Cucumber attachment ownership gives a reliable scenario attempt and step/hook relationship. It does not prove that a later Then assertion concerns one particular earlier request. When you have that relationship explicitly, use `check`:

```ts
import assert from "node:assert/strict";
import { Then } from "@cucumber/cucumber";
import type { ApiWorld } from "./world.js";

Then(
  "the response value is {int}",
  async function (this: ApiWorld, expected: number) {
    const actual = (await this.response!.json()).value;
    await this.evidence.check(
      this.response,
      {
        description: "Response value",
        subject: "body.value",
        expected,
        actual,
      },
      () => assert.equal(actual, expected),
    );
  },
);
```

`check` runs your assertion once and preserves its return value or original thrown error. It uses a recorder-owned WeakMap from the original `APIResponse` to its call ID. The assertion's attachment stays on its actual Then step and explicitly references the earlier call. Without this helper, failures are displayed at their verified step/hook or scenario scope; no timestamp or endpoint matching is used. Use `subject: 'status'` for an explicit HTTP-status expectation; a 401/404/500 alone is not classified as an unexpected response.

## Investigation UI

Dashboard is first, with **Scenario Pass Ratio**, **Execution Metrics**, and **HTTP Status Codes** panels. **Features**, **Scenarios**, and **Failed** provide Cucumber-first navigation. Feature summaries count executed pickles, not outline templates. Scenario cards lazily show attempt selection and ordered step/hook results; Background steps are labeled in each executed context. The original And/But keyword and inherited semantic keyword are retained. Outline examples and executed parameterized step text remain separate per row.

**Failed** includes failed/non-passing attempts and retry failures that eventually passed. Filter by feature, scenario, tag, step/search, failure category or relevant HTTP status. Setup/cleanup failures and failures without any HTTP request remain visible here. Global hook failures are run-level records, not fictional scenarios. Captured API calls appear directly inside their owning Given/When/Then step, Background step, or Before/After hook. Features, scenarios, steps and retry details start collapsed. API ×N indicators appear only on steps/hooks owning calls. Assertions remain under their actual validating steps. Explicit links to earlier responses are displayed as source context, without duplicating request rows. Request Details contains Request, Response and Assertions tabs, sanitized copy controls. Scenario and retry navigation remains in the main view. X, Escape and backdrop clicks return to the same filters, expanded scenario, focus and scroll position. All payloads are inert text.

First diagnostic case: **Failed → search `Investigate workflow` → expand the scenario → choose Retry 0 → failed `Then the response value is 999` → `#4 GET /value`**. The dialog shows HTTP 200, body `value: 7`, and an explicit assertion expected 999 / received 7 together.

## Counting and timing semantics

Messages are authoritative. Scenarios are grouped by pickle ID, attempts by `testCaseStarted.id`, and execution steps by `(testCaseStartedId, testStepId)`. Final scenario status uses the protocol's `getWorstTestStepResult` over the final attempt's actual results. Retries do not add scenarios. A missing lifecycle/result produces UNKNOWN/incomplete evidence, not a fabricated pass.

Gherkin-step and hook metrics are separately labeled and include **all attempts**, including skipped results. Cucumber's terminal summary in this version reports final-attempt test steps that also include scenario hooks; its number can therefore differ from the dashboard's Gherkin-only/all-attempt count. Run hooks are separate. Feature duration and scenario duration are sums of recorded step/hook durations, not parallel wall time; run duration uses lifecycle timestamps. HTTP timing statistics include only measured completed calls. Percentiles use linear interpolation (R7); median, p90, p95 and p99 handle empty/singleton data. They describe functional API observations, not server latency or load-test guarantees.

## Options and defaults

| Option                            | Default / meaning                                                                      |
| --------------------------------- | -------------------------------------------------------------------------------------- |
| `title`, `project`, `environment` | Optional sanitized display metadata                                                    |
| `bodies`                          | true; false disables both bodies                                                       |
| `requestBodies`, `responseBodies` | true; independently disable each side on the recorder                                  |
| `safeBodyKeys`                    | legacy compatibility option; ordinary JSON strings are now preserved                   |
| `sensitiveKeys`                   | additional sensitive field/header substrings                                           |
| `secretValues`                    | exact strings to remove; configure on both recorder and formatter                      |
| `textBodies`                      | false; opt in to reviewed plain/XML/HTML/malformed JSON text                           |
| `maxBodyBytes`                    | 16 KiB; marked truncated; inert text is additionally limited to 4 KiB                  |
| `maxExchangeBytes`                | 48 KiB completion record, clamped to 2–64 KiB; small start marker is separate          |
| `maxEvidenceBytes`                | 16 MiB HTTP/optional-evidence budget per report; native metadata/viewer are additional |
| `maxRecords`                      | 20,000 HTTP records                                                                    |
| `screenshots`                     | false; opt in to validated PNG attachments                                             |
| `textAttachments`                 | false; opt in to sanitized JSON; plain text additionally needs `textBodies`            |
| `maxAttachmentBytes`              | 512 KiB                                                                                |
| `externalArtifacts`               | false; opt in to reviewed local ZIP/WebM/MP4 references                                |

Malformed, unsupported-version or incomplete evidence produces visible warnings while other records remain usable. Omitted, empty, missing, pending and truncated bodies have explicit states. Body limits bound serialization, not Playwright's buffered response memory. Path basenames replace machine-specific source paths; unknown alphabetic endpoint segments and arbitrary labels cannot be identified as secrets automatically. See [SECURITY.md](SECURITY.md).

## Optional evidence

PNG screenshots may be explicitly attached with `await this.attach(await page.screenshot(), 'image/png')`; enable `screenshots` only for reviewed images because pixel content cannot be redacted. This does not require a browser in API-only projects. Use `await evidence.note({ status: 'ready', value: 7 })` for a sanitized structured note. Reviewed free-text notes need `textBodies: true` on capture and formatter.

For a manually generated Playwright trace/video, call `await evidence.artifact('trace.zip', 'application/zip')` and enable `externalArtifacts`. Only safe local ZIP/WebM/MP4 filenames are accepted. The optional artifact must be placed beside the HTML; it is explicitly labeled **external / not embedded**. The report UI, API evidence and allowed screenshots remain self-contained, but that optional trace is not. No automatic tracing, video capture, browser-network capture, private Cucumber context, or native Playwright Test adapter is implemented. The browser example creates a real trace through Playwright's documented `BrowserContext.tracing` API and retains the ZIP separately.

## Local development and regeneration

```powershell
npm ci
npm run build
npm run build:examples
npm run typecheck
npm run lint
npm run format:check
npm test
node tests/volume.cjs
npm run test:browser
npm run demo
npm run diagnostic
npm pack --dry-run
npm pack
```

`npm run demo` generates the normal report. `npm run diagnostic` deliberately exits 1. `npm test` runs real Cucumber suites and asserts their expected exit codes, including intentional failures. Browser tests are separate from consumer API suites and require installed Chrome. Every normal execution creates one timestamped current HTML file in `reports/` and moves prior execution reports to `report-history/`. `npm run report -- --tags "@normal and @negative"` selects tags and names the execution report from that expression; direct Cucumber execution uses the same managed output directory. Only scenarios selected by that execution appear. No per-feature, scenario or tag folders are created. Automated validation uses `../../work/cucumber-testing/runs/<case>/` for its report fixtures, raw messages, official HTML and logs; these never go into `reports/`. `npm run test:output` checks consecutive tag selections, one new HTML per execution, and history preservation. Volume tests record actual generation time/size for 10/100/500/1000 scenarios and up to 5,000 calls. No performance SLA or broader maximum is claimed.

## Troubleshooting and FAQ

- **Zero scenarios?** Verify your ESM config has a flat default export and points to the actual feature files. Tag filters select executed scenarios; outline templates are not extra scenarios.
- **Windows path parsing?** Use formatter tuple descriptors in config, or relative CLI paths. Unquoted drive-letter colons in CLI descriptors are ambiguous to Cucumber.
- **Calls missing?** Keep one recorder per World, bind `attach`, instrument the actual context/client, and await calls before the step/hook ends. Uninstrumented calls are outside capture.
- **Why does a passed scenario show a failed attempt?** Cucumber retried it. Final status and history are shown separately.
- **What is redacted?** Sensitive field/header names, access credentials, configured secret values and recognizable credential text. Ordinary JSON strings, non-sensitive headers and query values are preserved. Free text remains opt-in; binary and capture limits are unchanged. `safeBodyKeys` and `safeHeaderNames` remain accepted for compatibility but are no longer needed to reveal ordinary values.
- **Can I use only scenario reporting?** Yes. Configure the formatter and omit capture/Playwright.
- **Can I open the HTML directly?** Yes. It has inline assets/data, no server/CDN/telemetry, and a restrictive CSP. Optional external artifacts are labeled separately.
- **Global hooks?** BeforeAll/AfterAll results and worker-scoped lifecycle records are supported by verified Messages. Their public context does not provide World.attach; automatic API evidence in those global hooks is not claimed. Scenario Before/After API calls are captured and correlated.
- **Hard termination?** Cleanup cannot run after a hard kill. If a partial Messages file exists, replay it with `MessageCollector` and `renderReport` for an explicitly incomplete recovery report. The volume test reproduces this; it does not claim an automatically finalized hard-kill report.
- **Merging/shards?** Not verified or claimed. Separate runs need separate output targets. Do not concatenate unrelated streams or reuse World recorders across scenarios.
- **Other reporters?** This package does not sanitize independently written official HTML, Messages, traces, logs or third-party attachments. Review those separately before sharing.

## Internal boundary for future adapters

`/model` exports the versioned normalized interfaces and Cucumber `MessageCollector`; `/generate` exports `renderReport`. Collection, capture, normalization, aggregation, rendering and configuration are separate modules. Future adapters can supply a validated model, but native Playwright Test and playwright-bdd are not supported by this package today. The earlier native reporter is preserved as a separate backup.

## Release checklist

The repository and npm package are public. Before **each new version**, verify the compatibility matrix, run the full development checks, compare the real reports, inspect `npm pack --dry-run`, install the tarball in an independent consumer, check exports and optional peer dependencies, audit dependencies and privacy defaults, then authorize npm publication separately. Publishing a new version is irreversible; keep release credentials in the protected GitHub environment.

## References reviewed

- [Cucumber formatter plugins](https://github.com/cucumber/cucumber-js/blob/main/docs/custom_formatters.md), [configuration](https://github.com/cucumber/cucumber-js/blob/main/docs/configuration.md), and [hooks](https://github.com/cucumber/cucumber-js/blob/main/docs/support_files/hooks.md). Installed 13.3.0 public types and real envelopes were checked because main-branch documentation can describe unreleased changes.
- [Cucumber Messages](https://github.com/cucumber/messages) and [official HTML formatter](https://github.com/cucumber/html-formatter). The local official report is generated from the same execution as the custom diagnostic report.
- [Playwright APIRequestContext](https://playwright.dev/docs/api/class-apirequestcontext) and [npm package metadata](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/).
- [JMeter report reference](https://github.com/srenevasanks/jmeter-html-report-plugin), [TaskDesk framework](https://github.com/srenevasanks/playwright-typescript-api-automation), and [pw-api-plugin](https://github.com/sclavijosuero/pw-api-plugin). Existing disposable local checkouts and the supplied JMeter HTML were inspected; the earlier native reporter remains unchanged and backed up.

## Mixed diagnostics and report identity

The isolated `examples/features/comprehensive.feature` and `examples/steps/diagnostics.ts` add controlled diagnostic cases without changing existing business steps or assertions. Run `npm run test:mixed` for a real two-worker Cucumber execution with one retry, native message comparisons, naming tests and actual Chrome checks. The primary AND expression is `@test and @cucumber and @regression`. The genuine result is 40 distinct scenarios: 11 PASSED, 20 FAILED, 6 SKIPPED, 1 PENDING, 1 UNDEFINED, 1 AMBIGUOUS; 61 attempts, 175 calls. Its intentional exit code is 1. Retries are separate attempts rather than additional scenarios. UNKNOWN/incomplete runs are validated separately by interrupting Cucumber and recovering its partial Messages; these results are not merged into the primary execution.

Managed filenames use `{expression-name}_{YYYYMMDD_HHmmss}.html`, with the timestamp in Asia/Kolkata (IST). The heading, browser title and timestamp identify that same execution. A simple AND chain removes @ and and, keeping tag order: `@test and @cucumber and @regression` becomes `test_cucumber_regression_20261122_123245.html`. Parentheses wrapping a whole simple chain are ignored for the name. Complex expressions retain and/or/not, encode parentheses as group/end, replace other unsafe characters with underscores, truncate the readable prefix to 88 characters and append ten SHA256 hex characters of the exact effective expression. Different orders retain different names. Unusual/long simple names also use the hash suffix. Names are capped at 110 characters before the timestamp. The exact effective expression remains in report metadata; a single CLI expression retains its original spelling. No filter uses `cucumber_execution`. If the effective expression is unavailable, that same safe name is used with an explicit unavailable source, never tags guessed from selected scenarios.

Cucumber.js 13.3's formatter plugin context supplies Messages and formatter options, but no effective tag expression. For the supported pinned version, the configuration adapter reads CLI tags with the installed Cucumber CLI parser and combines configuration and CLI tags with its configuration merge. Repeated --tags, configuration tags, AND/OR/NOT and parentheses therefore follow Cucumber's own semantics. It does not change those options. This adapter deliberately uses version-checked internal parser/merge modules because the formatter API has no public equivalent; an unsupported version, unknown invocation or multiple selected configuration profiles falls back to an unavailable expression. Programmatic callers can supply their already-resolved expression and source. Explicit formatter stream mode remains available and makes no managed naming claim.

Exclusive filesystem creation prevents overwrites, including same-second or concurrent runs. A collision appends `_2`, `_3`, etc. after the timestamp; older files remain byte-for-byte unchanged. Test fixtures, native Messages, interrupted runs, screenshots, naming and collision checks live under `../../work/cucumber-testing/`, outside final output. The latest comprehensive report path and actual counts are recorded in `mixed-review/validation.json`.

## Skipped evidence and diagnostic errors

Status filters include PASSED, FAILED, SKIPPED, PENDING, UNDEFINED, AMBIGUOUS and UNKNOWN. The scenario chip is its final Cucumber outcome; step and hook chips are their individual native outcomes. A failed scenario may contain skipped steps. The pass ratio uses final PASSED scenarios divided by all distinct executed scenarios. Unselected features/scenarios are excluded, not counted as skipped.

Cucumber 13.3 supports returning `"skipped"` and `"pending"` from steps/hooks. It does not provide a skip-reason argument in that return value. The controlled diagnostic skip helper attaches `application/vnd.cucumber-playwright-skip+json` with `{"version":1,"reason":"Not applicable"}` via public World.attach before returning skipped. Reasons are accepted only for the attachment's actual owning SKIPPED step/hook, size-limited and sanitized. Native skipped-result messages are used when available. This is explicit execution evidence, not inference from names/tags. The diagnostic cases record Not applicable, Test data unavailable, Environment unavailable, Prerequisite not satisfied and Explicitly skipped. Steps with no recorded reason display **Reason not provided**, including later steps skipped by Cucumber. Later skipped steps show a preceding failure as context without assigning it as an independent reason. Ordinary consumer steps need no changes for standard reporting.

Raw error messages remain omitted by default for privacy. The isolated mixed diagnostics opt into `diagnosticErrorMessages` to show sanitized native exception messages (stack frames excluded), with configured secret redaction. This opt-in is intended only for reviewed diagnostic data; API bodies, headers, capture limits and assertion-to-response links still use the existing sanitizer. JSON Schema diagnostics exercise an actual object/required/type subset; this is not a general-purpose schema validator.

## Theme behavior verified in Chrome

The header's embedded SVG sun/moon button has an accessible next-action label, aria-pressed dark-state indication, fixed dimensions, hover contrast and visible keyboard focus. Mouse click, hover, Space and Enter were tested in both themes. The stable storage key is `cucumber-playwright-api-html-report.theme`. With no stored preference, the browser/OS color preference is used. Storage failures are caught; the button still works for the current page.

Chrome 157 on this Windows machine retained dark on local-file refresh and across two different file URLs, then retained a light selection on refresh. Cross-file localStorage sharing for file:// is browser-dependent and **not guaranteed**. Two distinct reports served from one loopback HTTP origin retained dark across refresh/navigation and then shared a subsequent light choice. A storage-denied test defaulted to OS dark and switched successfully. The reports remain fully offline-capable: no icon library, CDN, fetch or server is required. Actual browser evidence, screenshots and results are in `../../work/cucumber-testing/mixed-review/`.

## Consolidated review and retry presentation

The current review directory is `reports/` and contains one complete tag-named execution HTML. Managed output archives older HTML files to the sibling `report-history/` directory, preserving their contents; development fixtures and screenshots stay under `../../work/cucumber-testing/`. A single execution includes every selected scenario and all of its attempts. No per-status or retry HTML is generated.

Scenario headers show the final Cucumber outcome. A recovered scenario is labeled **Final: PASSED AFTER RETRY**, while the native final status remains PASSED. Attempt history cards show **Attempt 0 · Initial execution**, **Attempt 1 · Retry 1**, and any additional attempts, each with native status, summed step/hook duration, and call count. The cards and selector choose a whole-scenario attempt. Only that attempt’s steps, errors and captured requests are rendered below it. Initial failures are retained even when the final scenario passes. Not retried, passed on first attempt, recovered, and failed on every attempt are distinguished without changing distinct scenario totals.

Theme colors and icon opacity transition for 225 ms only after an explicit theme action. The stored preference is applied by an inline head script before body insertion; the initial paint has no theme animation. `prefers-reduced-motion: reduce` disables transitions. Browser checks sample intermediate body, card, row and text colors and both SVG opacities, verify fixed geometry, and inspect the initial dark paint.

`node tests/review.cjs` executes the comprehensive Cucumber CLI once with `--tags "@test and @cucumber and @regression" --retry 1 --parallel 2`, captures native Messages outside the output directory, and checks the same HTML in offline Chrome. Set `REVIEW_EXISTING=1` only to repeat browser/native-message checks against that saved execution without starting another Cucumber run. The real execution’s intentional exit status is recorded as 1. Validation evidence and screenshots are under `../../work/cucumber-testing/final-review/`.

## JMeter reference-aligned Request Details

Request Details follows the original local JMeter `buildReqHtml`, `buildResHtml`, `buildCurl` and modal CSS. Request sections are Copy as cURL, API Name, Endpoint, Method, Headers, Body. Response sections are Latency, Status, Headers, Body. Only actual explicitly linked assertions appear under Assertions. The modal has 80% width, a 900px maximum, a 90vh maximum height, 15px body padding, and Copy controls over the headers/body pre blocks. No exchange dump, query metadata, path panel or scenario tree is included.

Use `recorder.newContext(request, contextOptions)` or pass the exact context options to `recorder.instrument(existingContext, contextOptions)` to capture effective baseURL and configured default headers. For example: `const options = { baseURL: process.env.API_URL }; const raw = await request.newContext(options); const api = recorder.instrument(raw, options);`. These are public Playwright mechanisms; no private context fields or response-origin guesses are used. A relative request without supplied baseURL is marked incomplete and its cURL copy is disabled. The original context/request is called unchanged; response identity and original errors remain intact.

Context/request headers merge case-insensitively; per-request values override supplied defaults. Query parameters are appended following Playwright semantics, then sensitive values are redacted. JSON/form content types follow Playwright serialization. Authorization keeps only its Basic/Bearer scheme plus a redacted placeholder. Other sensitive values remain redacted; non-sensitive custom headers are readable by default, with sensitive header names still excluded. The captured configuration cannot promise automatic cookie-jar headers, authentication challenge exchanges or exact transport/wire headers; a concise warning states that the redacted cURL is not an exact reproduction. Replace placeholders before replay. Omitted, multipart, binary, disabled or truncated bodies are not fabricated.

`node tests/curl-check.cjs` validates generated cURL using Postman’s official `curl-to-postmanv2` importer and replays it using curl.exe against a controlled loopback API. It checks method, absolute URL/query, available headers/authentication and JSON/form/text payload structure, including apostrophes. The validation-only dependency is installed under `../../work/cucumber-testing/curl-import-check/`; it is not a runtime dependency. `node tests/reference-review.cjs` runs the original 40-scenario comprehensive selection, audits all 175 request dialogs/cURL buttons, checks collapsed hierarchy/API indicators, and compares Request/Response side by side in Chrome with the original HTML. Evidence is kept under `../../work/cucumber-testing/jmeter-review/`.

## Final integration and evidence boundaries (24 November 2026)

The Scenarios tab lists scenario headers immediately, with feature names as context. Features retains its expandable hierarchy. Scenarios, steps and retry details remain collapsed until explicitly opened. API Name uses an explicitly recorded `capture({name,method,url,...}, send)` name or a technical METHOD/path fallback; the Cucumber step or hook is separate execution context. Empty bodies and unrecorded headers have distinct empty states and no Copy buttons. Clipboard feedback reports success only after `writeText` resolves or `execCommand("copy")` returns true; failures are visible and the report remains usable when storage or clipboard permissions are blocked.

cURL redirect flags come from the captured effective `maxRedirects`: disabled means no --location; enabled includes the captured limit. Redaction warnings inspect only exported URL/headers/body, not unused internal metadata. For followed POSTs with nonempty payloads cURL uses its native POST/body behavior; complex 303 method changes for explicit methods or empty POSTs are flagged as a limitation instead of claiming exact wire reproduction. Empty request entity handling, content types and shell quoting are tested separately. Implicit cookies, challenge authentication and transport-generated headers are not automatically observed by this wrapper.

Formatter registration alone reports actual Cucumber features, steps, hooks, statuses, retries and native failure messages without changing step definitions. Cucumber Messages do not expose arbitrary assertion objects or APIRequestContext traffic. Formatter-only use still needs explicit API integration. The recommended setup command now applies that integration automatically through the public adapters and bootstrap described above; the lower-level API factory/World helper remains available for explicit integrations. No unsupported Playwright interception is used. Automatic setup captures supported Node assert equality calls and Playwright expect equality matchers through generated wrappers. The lower-level `recorder.check(response, details, assertion)` remains available for other explicitly integrated assertion types. Enable `diagnosticErrorMessages` only for reviewed data to display sanitized native messages; the conservative default omits raw error details. No automatic latest-request association or arbitrary expected/actual extraction is claimed.

## Reproduce macOS verification

Run the `macOS verification` workflow manually from [Actions](https://github.com/srenevasanks/cucumber-playwright-api-html-report/actions/workflows/macos-verification.yml). It uses macos-latest and Node24.11.1, installs browser runtimes, runs the reporter tests, packs the real npm artifact and verifies the pristine fixture under `tests/fixtures/independent-api`. The fixture first passes without the reporter; only its setup tool applies approved instrumentation. It validates exact7/20/24 totals, native ownership, privacy, offline UI, clipboard, idempotence and exact source rollback. A final acceptance execution follows rollback verification. Only the single acceptance HTML and its verification metadata are uploaded in the macos-acceptance Actions artifact; the tested tarball is uploaded separately. This workflow performs verification only; it does not publish a package.
