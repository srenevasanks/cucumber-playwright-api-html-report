# Playwright API HTML Report

One offline HTML report for API automation with **Cucumber.js, Playwright Test and Playwright-BDD**. Investigate scenarios, attempts, steps, hooks, requests, responses and genuine assertion results together.

[Download sample HTML](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/sample-report.html) · [Compatibility checks](https://github.com/srenevasanks/cucumber-playwright-api-html-report/actions/workflows/universal-api-verification.yml) · [Release notes](CHANGELOG.md)

![Execution dashboard](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/images/dashboard.png)

![Failure investigation](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/images/failed.png)

![Request details and assertion evidence](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/images/request-details.png)

These screenshots and the downloadable sample come from real API executions against a local demonstration server. The sample retains deliberately failed attempts followed by successful retries, so you can inspect HTTP `200`, response value `7`, expected value `999`, and the later response value `999`. Its credentials are artificial and redacted. Download the HTML and open it in a browser; no server is needed to view it.

## Install and set up

Version **2.0.0** is prepared for review. Install the supplied release tarball in an existing automation project:

```bash
npm install --save-dev ./cucumber-playwright-api-html-report-2.0.0.tgz
npx cucumber-playwright-api-html-report setup --dry-run
npx cucumber-playwright-api-html-report setup
```

Setup shows the proposed changes and asks for approval. It adapts recognized configuration, imports and callbacks, preserves existing reporters and keeps backups. It does not upgrade your framework or add logging to individual tests. Installing the package alone does not enable capture.

Continue using your original runner commands, for example:

```bash
# Cucumber.js
npx cucumber-js --tags "@smoke"

# Playwright Test
npx playwright test

# Playwright-BDD: regenerate with your existing bddgen command first
npx bddgen
npx playwright test
```

Use `setup --framework cucumber|playwright|playwright-bdd --config <file>` when detection is ambiguous. Reviewed noninteractive setup accepts `--yes`. Repeating setup is idempotent. Undo it with:

```bash
npx cucumber-playwright-api-html-report rollback --dry-run
npx cucumber-playwright-api-html-report rollback
```

Keep `.cucumber-api-report` backups until rollback is no longer needed. Rollback protects files edited after setup. When moving from an earlier generated integration, roll back with the original backups before running the new setup.

## What you get

- Framework-first navigation: features/scenarios or native tests, execution attempts, hooks and steps.
- Actual HTTP methods, endpoints, statuses, timing, sanitized headers and bodies. An expected `404`, an assertion failure after `200`, and a transport error remain distinct.
- Supported Node.js and Playwright equality assertions, actual expected/received values and response identity links, including recognized JSONPath/XPath expressions.
- Global and worker evidence in its own scope; per-scenario evidence under the actual step or hook.
- Request, Response and Assertions details, sanitized Copy as cURL, search, filters and light/dark themes.
- Exactly one consolidated current execution HTML from this reporter in `reports/`; its previous executions follow the archive policy in `report-history/`. Existing reporters keep their own output files, including HTML in a shared folder. Tag/profile selections include only the selected scenarios. Temporary verification outputs stay separate.
- Native Playwright blob report consolidation with sanitized hook companions for distributed runs.

## Investigate one execution

Start with Dashboard, Features, Scenarios or Failed. Requests stay under their actual step, hook and retry; global and worker evidence stays separate. Failed also exposes observed request/assertion failures that were handled by the test, without changing its final framework outcome.

Dashboard includes a searchable chronological timeline, the earliest recorded failures, endpoint duration statistics and links to the slowest calls. Timestamps identify their source; ties, incomplete callbacks and cross-worker clock uncertainty remain explicit. HTTP errors, SDK request throws, GraphQL `errors` arrays and assertion failures are separate facts, not automatic root-cause conclusions.

Open a request for sanitized Request, Response and Assertions evidence, observed trace/correlation headers, raw content, copy controls and cURL. JSON and XML have readable formatting; HTML and SVG remain inert text. Raster images have safe previews. PDF, ZIP and other binary content can be downloaded from the HTML with captured-byte counts and SHA-256. Multipart fields and supported file buffers remain individually inspectable.

For retries, use **Compare retry evidence**. Request, response and assertion differences are shown by path and can be downloaded. Calls are aligned by named scope, method, path and occurrence; this positional comparison does not establish API identity or dependency. Original attempts remain available independently.

## Capture settings

Text and binary API bodies are captured automatically. Configurable byte/depth/record budgets produce visible omission markers; there are no hidden 4 KiB string or 100-item JSON cutoffs. Set a byte limit to `0` to disable it. [Capture budgets, privacy, exception messages and replay details](https://github.com/srenevasanks/cucumber-playwright-api-html-report/blob/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/capture.md) explain the defaults and configuration.

Copies, comparisons and downloads use sanitized evidence. Binary contents are opaque; unknown credentials cannot be detected reliably. Review reports before sharing them.

## Compatibility

Node.js **22.12+ within 22.x**, or **24.x**, is required. The release matrix runs these exact combinations on hosted Windows, Ubuntu 24.04 and macOS, using Node **22.21.1** and **24.11.1**. Check the successful workflow run for the reviewed commit; peer dependency ranges do not certify every possible version combination.

| Runner                 | Playwright | Source / module       | Architecture                             |
| ---------------------- | ---------- | --------------------- | ---------------------------------------- |
| Playwright Test 1.56.1 | 1.56.1     | JavaScript / CommonJS | Custom client and derived fixtures       |
| Playwright Test 1.60.0 | 1.60.0     | JavaScript / ESM      | Static SDK imports and fixtures          |
| Playwright Test 1.65.1 | 1.65.1     | TypeScript / ESM      | Two projects, NodeNext build             |
| Cucumber.js 12.2.0     | 1.56.1     | JavaScript / ESM      | Profiles and existing formatters         |
| Cucumber.js 12.4.0     | 1.60.0     | TypeScript / ESM      | YAML profiles, frozen custom World       |
| Cucumber.js 13.3.0     | 1.65.1     | TypeScript / CommonJS | JSON profiles, existing build            |
| Playwright-BDD 8.4.1   | 1.56.1     | TypeScript / CommonJS | Custom TestType and original generator   |
| Playwright-BDD 9.0.0   | 1.60.0     | TypeScript / ESM      | Worker/step hooks and fixtures           |
| Playwright-BDD 9.2.1   | 1.65.1     | JavaScript / ESM      | Namespace imports and original generator |

Each consumer is executed before installation, then with the actual tarball, and again after rollback. Checks compare native results, existing reporters, request/response identities, assertion ownership, privacy, idempotence, parallel workers and retries. Offline browser checks exercise the report and clipboard.

## Capture boundaries

Automatic setup supports recognized source imports and callback structures, including source-visible custom API clients. Opaque precompiled clients, dynamic imports, unsupported callback syntax and arbitrary assertion libraries are not automatically instrumented. Unsafe configurations are refused before changes.

Hooks include native suite/test hooks and fixtures, configured global setup/teardown and returned cleanup, Cucumber lifecycle/step hooks, and BDD scenario/step hooks. BDD 9 additionally exposes worker hooks. A genuine failure in a callback remains failed when that callback also requests a skip, including a failure in `finally` or a synchronous soft assertion. Callback completion can remain **Unknown** when the runner aborts it; the native owning failure remains visible. Unsupported matcher operands, including asynchronous soft/poll assertions, are explicitly unavailable rather than invented.

Cucumber distributed-stream merging, UI/watch mode, repeated in-process runner sessions and abrupt process termination are not verified. Graceful SIGINT checks run on Unix; Windows forced termination is not claimed as graceful shutdown.

Credentials and configured secret values are redacted before embedding or copying. Unknown secrets and screenshot pixels cannot be recognized reliably. Review reports before sharing real payloads. See [Security and privacy](SECURITY.md).

## License

MIT
