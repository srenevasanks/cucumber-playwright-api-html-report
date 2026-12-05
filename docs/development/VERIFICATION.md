# Release verification

## Acceptance gate

Version 2.0.0 is an unpublished candidate on `development/universal-api-reporter`, reviewed through PR #2. Release acceptance requires the complete **55-job** compatibility workflow for the exact reviewed commit: 54 independent consumers and one quality job. A queued, cancelled or unexecuted job is not a pass. Historical successful commits do not verify later implementation changes.

[Inspect workflow runs and artifacts](https://github.com/srenevasanks/cucumber-playwright-api-html-report/actions/workflows/universal-api-verification.yml). Each consumer artifact contains native execution totals, setup/idempotence/rollback results, hook evidence totals, package inventory, one primary execution HTML, one separate hook-execution HTML, one separate forensic execution HTML and genuine offline browser screenshots. The designated macOS Cucumber 13 / Node 24 job additionally retains the seven-scenario acceptance execution.

## Exact compatibility matrix

Each row is executed on genuine GitHub-hosted Ubuntu 24.04, Windows and macOS, with Node 22.21.1 and 24.11.1. These are exact combinations, not all cross-products inside peer dependency ranges.

| Framework       | Framework version | Playwright | Source / module       | Configuration / architecture                   |
| --------------- | ----------------- | ---------- | --------------------- | ---------------------------------------------- |
| Playwright Test | 1.56.1            | 1.56.1     | JavaScript / CommonJS | Custom client, derived fixture, shared context |
| Playwright Test | 1.60.0            | 1.60.0     | JavaScript / ESM      | Static SDK imports, derived fixtures           |
| Playwright Test | 1.65.1            | 1.65.1     | TypeScript / ESM      | NodeNext build, two native projects            |
| Cucumber.js     | 12.2.0            | 1.56.1     | JavaScript / ESM      | Profiles and existing formatters               |
| Cucumber.js     | 12.4.0            | 1.60.0     | TypeScript / ESM      | YAML profiles, frozen custom World             |
| Cucumber.js     | 13.3.0            | 1.65.1     | TypeScript / CommonJS | JSON profiles, existing TypeScript build       |
| Playwright-BDD  | 8.4.1             | 1.56.1     | TypeScript / CommonJS | Custom TestType and original bddgen            |
| Playwright-BDD  | 9.0.0             | 1.60.0     | TypeScript / ESM      | Worker/step hooks and fixtures                 |
| Playwright-BDD  | 9.2.1             | 1.65.1     | JavaScript / ESM      | Namespace imports and original bddgen          |

## Independent execution evidence

`tests/universal-consumer.cjs` and `tests/hooks-consumer.cjs` create fresh projects in OS temporary directories. They execute the original SDKs/reporters before installing the actual npm tarball. Setup is dry-run first, approved, applied and validated without manual consumer test edits or dependency upgrades. Repeated setup must be idempotent; rollback restores original source bytes, and the unmodified original suite runs again.

A separate client-invocation log assigns a UUID before each SDK call. The actual server records and echoes that identity. Captured attempts must match independent invocations exactly once; completed responses must match the server identity and real body. Only deliberately interrupted/global-timeout executions allow undelivered attempts, with no HTTP status or invented response assertions. Missing delivered evidence cannot be excused by a skipped fixture or test.

Lifecycle checks cover native suite/test hooks, custom test and worker fixtures, configured global setup/teardown and returned cleanup, Cucumber lifecycle/step hooks, BDD scenario/step hooks, and BDD 9 worker hooks. They exercise multiple calls/assertions, actual failures, skips, timeouts, asynchronous callbacks, late cleanup and repeated retries. Native suite skips followed by failing cleanup preserve both outcomes. A skip requested in the same callback as a genuine `finally` failure or two preceding synchronous soft failures must preserve the actual failures and response associations. Native suite/test hooks and BDD scenario hooks exercise these combinations against the unmodified SDK baseline. Fixture setup/teardown skips and BDD worker skip containers must not become false failures. Timed-out callbacks whose completion cannot be observed remain UNKNOWN while the native owning failure remains visible.

Real JSONPath/XPath equality assertions retain actual response identity, including assertions in later steps/hooks. Synchronous Playwright soft equality uses the public error count. Unsupported operands are explicitly unavailable. Global requests remain global/worker evidence rather than being assigned to unrelated scenarios.

Native tests execute and consolidate two real blob shards. Cucumber profiles execute consecutive smoke/regression selections and verify that only the latest selected scenarios appear in one current package-owned HTML. Existing native/BDD HTML sentinels and Cucumber's original HTML formatter share the output folder and must retain their configured outputs without being archived by this package. Unit checks also preserve unrelated HTML and directories ending in .html. Offline Chromium checks Dashboard, Features, Scenarios, Failed, scenario/global request dialogs, all tabs, sanitized cURL and Escape/focus/scroll restoration.

## Previous checkpoint evidence (not verification of the current forensics changes)

Fresh 2.0.0 tarball installation passed the retained independent consumer: **7/7 scenarios, 20 actual requests, 24 assertions**, all 20 dialogs and clipboard checks offline, approved setup, verified backups, idempotence and exact rollback.

The separate diagnostic execution contains **2 features, 3 deliberately failed scenarios, 9 attempts, 169 requests and 367 assertions**. HTTP 200 and response value 7 remain inspectable alongside expected 999 / actual 7. Its three browser screenshots and downloadable sample use that real execution, with artificial credentials redacted.

Targeted native checks passed on Playwright 1.56.1, 1.60.0 and 1.65.1. BDD fixture checks passed on 8.4.1, 9.0.0 and 9.2.1; BDD 9 worker failure/skip/timeout checks also ran independently. These local checks supplement rather than replace the final complete OS/Node matrix.

The retained regression profiles, security suites, redaction tests, synthetic volume/offline performance checks, typecheck, lint and whole-repository formatting are required gates. Synthetic volume data is not counted as genuine API evidence. The checked dependency audit reported zero advisories; CI repeats the audit.

Approved template SHA-256: `8be72ea760c008d6fcaba9b434e7377c4ac5738b558debef45676058b394368f`.

Approved CSS SHA-256: `0487445c641f4a0bdf479a7e7fb23556751ca433b686583859c226a6ad76be64`.

Viewer functional behavior reuses the approved components; the layout and styles are unchanged.

## Boundaries and release controls

Only executed SDK/OS/Node/language/configuration tuples are verified. Opaque precompiled/dynamically resolved clients, arbitrary matchers, asynchronous soft/poll operands, unsafe callback syntax, Cucumber distributed streams, UI/watch/in-process reuse and abrupt process kills remain outside the verified scope. Unix runs exercise genuine SIGINT; Windows force termination is not claimed as graceful shutdown. Linux browser verification is explicitly Ubuntu 24.04.

WorkerInfo lacks public skip annotations. The callback observer recognizes the exact fixture control signal exercised in supported SDKs, without importing private runner modules; unknown signals remain failures. Native skip containers additionally require public expected-skip state and a control error absent from actual result.errors, so real cleanup failures remain authoritative. See ARCHITECTURE.md.

The README uses immutable links to genuine report assets. Public sample generation is manual and uploads review artifacts; it cannot push to main. The prepared npm workflow requires explicit manual publication confirmation, main, the named publication environment, an unpublished version and a complete successful compatibility run on that exact commit. The existing environment has no GitHub reviewer-protection rules; approval is enforced by the explicit manual workflow confirmation. Publication has not been executed for this candidate.

Existing published versions remain unchanged. No main merge, release tag or npm publication is part of this verification.

## Current forensics verification method

The new source must pass a complete new compatibility run before release readiness is claimed. Historical totals above do not verify this implementation.

The original consumer fixture now includes real nested/large JSON, declared encodings, XML/SOAP/HTML/CSV, GraphQL POSTs and errors, malformed content, PDF/PNG/ZIP/opaque binary, multipart and repeated URL-encoded fields. It exercises pagination, redirect final URLs, complete returned stream bodies, interim-1xx followed by final responses, network closure and timeout without invented HTTP statuses. A separate server oracle compares actual bytes, duplicate headers, statuses and request identities. Client invocation timings bound captured SDK timestamps. Retry values 7, 8 and 999 prove retained attempt evidence and actual recovery.

Forensic browser checks open every response fixture offline, compare downloaded binary bytes, inspect request binary/multipart downloads, test shell-specific clipboard output, locate timeline failures and slow endpoints, and compare retries. Script-bearing HTML/SVG is rendered inertly. Configured body limits run separately from full-payload cases; a Cucumber static-limit consumer is generated before installation rather than edited after setup. Root security tests additionally replay real cURL commands against an echo server, verify custom serializers run once, validate malformed attachment handling and enforce explicit capture policies.

The response-format and exact framework/hook result matrices are generated from completed artifacts after execution. Synthetic volume tests remain separate from genuine API evidence. No source change is verified by an earlier successful workflow.
