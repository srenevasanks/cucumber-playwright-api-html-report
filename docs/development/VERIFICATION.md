# Development verification record

**Active verification:** the hook implementation and expanded 55-job matrix are undergoing a complete new run. Release readiness is NOT YET DECLARED. The 37-job result below is a historical checkpoint and does not cover current hook/configuration changes. Public npm versions and main remain unchanged.

The timeout cleanup and project-privacy additions require a further full run. Earlier runtime checkpoint: `9b7833e`. Its run: https://github.com/srenevasanks/cucumber-playwright-api-html-report/actions/runs/47045492791 (status must be checked live). The previous expanded run at `2ab740a` exposed a Cucumber 12.2 ESM baseline fixture error, corrected before this run, and one Windows BDD 8 traffic mismatch still under investigation. No failed or unexecuted job is counted as a pass.

## Historical checkpoint: evidence identity

- Runtime and dependency commit: `621570ce6390e815eb2a9322dd3f1d4baa7e1ec5`.
- Review PR: https://github.com/srenevasanks/cucumber-playwright-api-html-report/pull/2
- Final matrix run: https://github.com/srenevasanks/cucumber-playwright-api-html-report/actions/runs/46964481579
- Final matrix status: **PASSED, 37/37 jobs**: 36 independent packed consumers and one quality job. All 36 artifacts were downloaded and independently checked for exact scenario/attempt/request/assertion totals, setup/idempotence/rollback success, one HTML per execution and absence of the seeded credentials. Each platform has 12 passing consumers.
- Attempt 1 completed 33 jobs successfully; four macOS jobs never acquired runners. GitHub check annotations reported hosted macOS ARM64 capacity constraints. Rerunning unsuccessful jobs on the same commit completed all four successfully in attempt 2. Cancelled/unexecuted jobs were never counted as passes. A later proposed workflow cancellation was rejected by automatic approval review and was not executed; the final queued job acquired its runner and completed normally. No runtime code was changed during these retries.
- Local installed consumer tests use the built `.tgz`, not imports from repository runtime source. The fixture generator is `tests/universal-consumer.cjs`; each invocation creates a new standalone project in the operating system temporary directory, installs its actual SDKs, runs its baseline, then installs the reporter tarball.

## Exact matrix

Each row runs on genuine GitHub-hosted `ubuntu-latest`, `windows-latest` and `macos-latest`, under Node 22.21.1 and 24.11.1. This is six exact combinations repeated across three operating systems and two Node versions, not all possible framework/language/module combinations in peer dependency ranges.

| Framework              | SDKs                               | Source/module         | Structure                                                                                  | Scenarios / attempts / calls / assertions |
| ---------------------- | ---------------------------------- | --------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------- |
| Native Playwright Test | Playwright 1.56.1                  | JavaScript / CommonJS | Callable SDK module, custom API client, imported derived fixture, shared BeforeAll context | 12 / 14 / 38 / 15                         |
| Native Playwright Test | Playwright 1.65.1                  | TypeScript / ESM      | Two native projects; actual TypeScript compilation; custom API client and fixture          | 24 / 28 / 76 / 30                         |
| Cucumber.js            | Cucumber 12.2.0, Playwright 1.56.1 | JavaScript / ESM      | Existing summary and JSON formatters, multiple/compact profiles                            | 4 / 6 / 14 / 8                            |
| Cucumber.js            | Cucumber 13.3.0, Playwright 1.65.1 | TypeScript / CommonJS | Existing TypeScript build and custom API client                                            | 4 / 6 / 14 / 8                            |
| Playwright-BDD         | BDD 8.4.1, Playwright 1.56.1       | TypeScript / CommonJS | Custom BDD TestType fixture and original bddgen command                                    | 4 / 6 / 20 / 12                           |
| Playwright-BDD         | BDD 9.2.1, Playwright 1.65.1       | JavaScript / ESM      | Default namespace imports and original bddgen command                                      | 4 / 6 / 20 / 10                           |

These consumers deliberately include a genuine failed equality assertion (expected 999, actual 7) and a retry that later passes. Their baseline and installed native outcomes must agree, including the intentional failures. A passing integration job means the reporter preserved those original outcomes; it does not mean every diagnostic scenario passed. Native fixtures additionally contain an expected failure, skip, expected 404 and transport error with no status. No passing scenario is inferred from HTTP status.

The retained separate seven-scenario Cucumber fixture is an entirely passing baseline: local Windows verification passed 7/7 before and after installation, 20 API requests, 24 assertions, 14 hooks, 32 steps and 17 later-step assertion links. It verified all 20 request dialogs and sanitized clipboard values offline. This additional fixture is local Windows evidence, not a new cross-platform claim.

## What each matrix consumer verifies

1. Its original runner and original reporters execute before reporter installation. Installation uses only the actual packed npm artifact.
2. Dry-run changes no files. Missing approval is refused. Approved setup preserves runner commands, dependencies and existing reporters; no manual scenario, step, hook, client or assertion edits are made by the test harness after installation.
3. The package's own reversible source adaptation and configuration adapter establish capture. Native fixture signatures remain public and recognizable. Recognized equality operands retain their real values and native execution behavior.
4. Parallel execution, concurrent calls, hooks, retries, expected failures and sequential execution retain native results and per-attempt request ownership. Late asynchronous requests and assertions from a closed test do not enter the next test. Imported CommonJS and ESM fixtures both retain their assertions.
5. Cucumber profile/tag selections retain the selected scenarios, terminal summary and JSON formatter. A smoke run followed by a full run replaces the current report with the latest selected execution.
6. Native Playwright consumers generate two actual blob shards and invoke the SDK's public merge-reports command. Merged test/project identities, attempt outcomes, request/assertion counts and original timing are checked.
7. Exactly one current consolidated HTML exists. Temporary consumer reports stay outside final deliverables. The report contains real API responses, sanitized values, and linked failed assertions.
8. Setup is idempotent. Rollback refuses modified sources, corrupted backups and escaped backup paths before any restoration, then restores original managed source bytes and removes generated configuration files. Original tests execute again after rollback.
9. Chromium opens the report from a file URL with no external requests or page errors. Dashboard, Features, Scenarios, Failed, Request/Response/Assertions, sanitized Copy as cURL, Escape, focus and scroll restoration are checked.

## Quality and security

Confirmed defects found during this work were corrected and covered by executable regressions:

- Cucumber parallel result comparison depended on completion order; the harness now compares scenario/step identities and actual outcomes.
- Native expected-failure annotations and skips must not invent retries or override unexpected timeouts; public outcomes and observed attempts are authoritative.
- Public native timing and BDD feature/line metadata are retained rather than fabricated from generation time or outline suite titles.
- Late promises could inherit a later test through a global current-test lookup; public callback TestInfo scopes now isolate them and tests assert that both late HTTP and assertions are excluded from the next test.
- CommonJS SDK imports must remain callable, and chained exported custom fixtures must retain callback and assertion ownership; packed consumer checks exercise both forms.
- BDD ESM namespace destructuring initially lost its factory binding and captured no calls; symbol-aware adaptation and a focused regression now cover that path.
- Adding a Cucumber formatter on stdout could replace the original terminal formatter; a private empty file sink retains the original terminal output and is removed on completion.
- Corrupt or escaped rollback backups could be unsafe; the entire restore set is validated before the first restoration, and the independent consumer verifies no source is overwritten on rejection.

The quality job builds the package and retained examples, type-checks, lints, checks changed-work formatting, executes eight real Cucumber profiles, automatic capture/redaction, attachment security, failure resilience, synthetic volume/performance and packed CommonJS/ESM assertion regressions. Synthetic volume data is explicitly labelled; it is never represented as genuine API execution evidence.

The final quality job passed. Its synthetic 1,000-scenario/5,000-call browser check measured approximately 266 ms to load/browse and 18 ms to filter on the Ubuntu Node 24 runner. Those measurements describe that fixture and environment, not a general performance guarantee. Retained packed CommonJS and ESM assertion regressions each captured 14 real calls and 18 assertions across seven scenarios/eight attempts with deliberate failures intact.

Local build, types, lint, scoped formatting, npm pack dry-run and actual npm pack pass. Retained real Cucumber profile results include normal 9 scenarios/36 calls, diagnostic 12 scenarios/21 attempts/69 calls, edge 28 scenarios/72 calls, tags 4 scenarios/12 calls, and no-API/global-hook failures. These expected failure profiles are checked against their intended native outcomes.

Security checks cover bounded/malformed attachment records, omission of unknown fields, second-pass request/response/assertion redaction, diagnostic privacy, unknown assertion call IDs, HTML-safe serialization, real response identity, genuine fetch Request data and body limits. Raw consumer logs are development diagnostics and must not be assumed safe to share. Global work or unsupported assertion operands are not fabricated.

The full development dependency audit initially reported a critical Windows command-injection advisory in transitive ESLint dependency cross-spawn 7.0.6 (GHSA-ghv9-86vm-4v8m). A targeted compatible lockfile update resolved cross-spawn to **7.1.2**. Both full and production-only npm audit subsequently reported zero advisories. This is an advisory database observation, not a guarantee that no vulnerability exists. No consumer SDK dependency is upgraded by setup.

Repository-wide `npm run format:check` still exits 1 for three unchanged pre-existing files: README.md, CHANGELOG.md and scripts/generate-readme-screenshots.cjs. The public README is explicitly frozen by the task. No formatting assertion was weakened, ignored by configuration or claimed passed. Scoped formatting for implementation, new tests, development docs and the new workflow passes.

## Preserved design and review artifacts

Approved source hashes match the pre-implementation inventory:

| File            | SHA-256                                                          |
| --------------- | ---------------------------------------------------------------- |
| src/report.html | 8be72ea760c008d6fcaba9b434e7377c4ac5738b558debef45676058b394368f |
| src/view.css    | 0487445c641f4a0bdf479a7e7fb23556751ca433b686583859c226a6ad76be64 |
| src/view.js     | 3191034331fe121efb8df0a3cb773164dce6e2f718640e396934c98da63b03e2 |

Only framework-specific wording is substituted in the renderer for native reports, which must not claim Cucumber Messages as their authority. The layout, styles, viewer source and interactions remain unchanged.

The local review directory is `outputs/universal-api-reporter-review-20261202` beside the reporter source project. It contains exactly one `report.html`, the local installable 1.0.1 tarball, verification JSON and three screenshots. This real final native execution has 12 scenarios, 14 attempts, 38 requests and 15 assertions; 10 scenarios pass, one deliberately fails and one is skipped. Open Failed, expand api.spec.cjs, open assertion failure, expand an attempt and investigate value, then select GET /ok. Response shows HTTP 200 and value 7; Assertions shows expected 999, actual 7 and FAIL.

## Exclusions and release recommendation

See ARCHITECTURE.md for the technical boundaries. Opaque/precompiled or computed clients, arbitrary assertion libraries and matchers, callback forms that cannot be safely adapted, browser-created contexts, unscoped global/worker traffic, Cucumber distributed stream merging, missing blob shards, untested configuration styles and untested dependency versions are not claimed supported. JSON/YAML Cucumber setup and unsafe/ambiguous architectures fail preflight. Legacy generated wrappers require rollback/setup. BDD generation must run after setup.

The implemented finite compatibility scope and its automated matrix are **verified and ready for code review**. A universal or production release recommendation remains **BLOCKED**: the full repository formatting gate still fails on the three preserved files, the public installation documentation is intentionally frozen at the current released behavior, and unsupported architectures must remain explicitly excluded. Matrix success does not justify a universal compatibility claim. No npm publication, main merge or release version change has occurred.

The final local tarball SHA-256 is `729c1bc677974e53a30930be5246a60521375f7425980fdd512333dc5f1529e5`. It is a development build retaining version 1.0.1, not a replacement of the registry release. Any commit following the tested runtime commit for this record changes documentation only.
