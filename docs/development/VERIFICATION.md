# Verification record

## Current gate

PR #2, `development/universal-api-reporter`. The latest BDD hook ownership correction is being checked locally before a new complete matrix run. Runtime checkpoint `3997c37` completed 53 passing jobs; two macOS jobs were cancelled before obtaining runners, so that run was not a complete pass. Artifact inspection additionally found BDD hooks classified as ordinary steps and SDK-timeout callbacks incorrectly marked passed. Targeted public-span/attachment regressions now cover these issues. Release readiness remains pending. Historical successful runs do not verify later changes. No merge or npm publication has occurred.

## Exact compatibility matrix

Each row is executed on genuine GitHub-hosted Ubuntu 24.04, Windows and macOS, with Node 22.21.1 and 24.11.1: 54 independent consumers plus one quality job. These are exact combinations, not all possible combinations inside peer ranges.

| Framework       | Framework version | Playwright | Source / module       | Configuration / architecture                    |
| --------------- | ----------------- | ---------- | --------------------- | ----------------------------------------------- |
| Playwright Test | 1.56.1            | 1.56.1     | JavaScript / CommonJS | Custom client, derived fixture, shared context  |
| Playwright Test | 1.60.0            | 1.60.0     | JavaScript / ESM      | Static SDK imports, derived fixtures            |
| Playwright Test | 1.65.1            | 1.65.1     | TypeScript / ESM      | Compiled TypeScript, two native projects        |
| Cucumber.js     | 12.2.0            | 1.56.1     | JavaScript / ESM      | Native profiles and existing formatters         |
| Cucumber.js     | 12.4.0            | 1.60.0     | TypeScript / ESM      | YAML object profiles, frozen custom World       |
| Cucumber.js     | 13.3.0            | 1.65.1     | TypeScript / CommonJS | JSON object profiles, existing TypeScript build |
| Playwright-BDD  | 8.4.1             | 1.56.1     | TypeScript / CommonJS | Custom BDD TestType and original bddgen         |
| Playwright-BDD  | 9.0.0             | 1.60.0     | TypeScript / ESM      | Worker and step hooks, fixtures                 |
| Playwright-BDD  | 9.2.1             | 1.65.1     | JavaScript / ESM      | Namespace SDK import and original bddgen        |

## Independent verification method

`tests/universal-consumer.cjs` and `tests/hooks-consumer.cjs` create fresh projects in OS temporary directories. They install the consumer SDKs and run the original tests/reporters before installing the actual npm tarball. Setup is shown as a dry run, requires approval, preserves dependencies and runner commands, is idempotent, and is rolled back to original source bytes. Native outcomes are compared before and after installation, including deliberate failures. No reporter-specific test edits are made manually after installation.

An independent client-invocation log assigns each actual request a UUID before SDK invocation. The real server records and echoes that identity. Captured attempts must match independent invocations exactly once; completed responses must match the server identity and actual body. Only intentionally interrupted/global-timeout executions allow undelivered attempts, which must have no invented status/response assertions.

Coverage includes multiple features, outlines, scenarios and steps; parallel/sequential execution; multiple sequential/concurrent calls; retries with two failures then success; failing assertion-only steps; earlier successful steps followed by failure; no-request scenarios; native skip, pending/undefined Cucumber steps, timeouts and Unix SIGINT. HTTP responses and native execution outcomes remain independent.

Lifecycle fixtures exercise suite and per-test hooks, Cucumber Before/After/BeforeStep/AfterStep, BDD step/worker hooks, global setup/teardown and returned cleanup, custom test/worker fixtures, callback and asynchronous hooks, failed/skipped/timed-out hooks and late cleanup. Global evidence must not be assigned to a scenario. Unknown completion stays UNKNOWN. Where Cucumber lacks an individual public step-hook result, measured callback completion is labelled separately from the authoritative owning step outcome.

JSONPath/XPath assertions use real response provenance. Shared parsed responses are asserted in later steps and step hooks. Credentials copied into primitive aliases remain redacted within their actual attempt. Synchronous soft equality preserves real native errors. Unsupported operand capture produces an explicit bounded warning rather than fabricated assertion results.

Native tests generate and merge two real blob shards with sanitized hook companions. Cucumber distributed stream merging is not implemented. Consecutive smoke/regression profile selections verify the latest selected scenarios and one current HTML. Offline Chromium checks Dashboard, Features, Scenarios, Failed, scenario/global request dialogs, all tabs, sanitized Copy as cURL and Escape/focus/scroll restoration.

## Local current checkpoint

Build, examples/regression profiles, typecheck, lint, full repository formatting and both security suites pass. The dependency audit reports zero advisories at the checked time. The fresh retained independent consumer passes 7/7 scenarios before and after setup, with 20 requests, 24 assertions, all 20 dialogs/clipboard values verified offline, idempotent setup and exact rollback. A separate fresh Cucumber hook diagnostic passes offline browser checks and shows HTTP 200, response value 7 and expected 999/actual 7.

Approved template SHA-256: `8be72ea760c008d6fcaba9b434e7377c4ac5738b558debef45676058b394368f`.
Approved CSS SHA-256: `0487445c641f4a0bdf479a7e7fb23556751ca433b686583859c226a6ad76be64`.
Viewer functional changes reuse the existing components; the approved layout/styles remain unchanged.

## CI history and boundaries

The earlier runtime `9b7833e` passed [55/55 jobs](https://github.com/srenevasanks/cucumber-playwright-api-html-report/actions/runs/47045492791). Subsequent timeout-cleanup, privacy, hook ownership and security changes require the current complete run. Superseded runs are retained in Actions history and cancelled/unexecuted jobs are not passes.

Ubuntu 26.04 browser dependency installation failed on unavailable font packages. The full Linux matrix is explicitly Ubuntu 24.04; Ubuntu 26.04 browser compatibility is not claimed. Windows force termination is not presented as graceful SIGINT. macOS uses genuine hosted runners, never inferred compatibility.

Unsupported/unverified boundaries include opaque precompiled/dynamically resolved clients, arbitrary assertion libraries/matchers, async soft/poll operands, unsafe callback/fixture syntax, untested version/configuration combinations, UI/watch/in-process runner reuse and abrupt process kills. Legacy generated setup requires rollback followed by setup; original backups must be retained. See ARCHITECTURE.md for details.

Public release materials and the final versioned package will be prepared after functional verification succeeds. Existing registry history (`0.0.0-stage`, `1.0.0`, `1.0.1`) remains unchanged. A proposed 2.0.0 general-availability release has not been published.
