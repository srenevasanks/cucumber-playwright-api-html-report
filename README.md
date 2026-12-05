# Playwright API HTML Report

**One consolidated HTML report for Playwright API test automation.**

Explore features, scenarios, steps, hooks, API requests, responses, assertions,
failures, and retries in a single offline report. Built for Cucumber.js,
Playwright Test, and Playwright-BDD.

## Report screenshots

**Dashboard** — Execution summary, API statistics, and timeline.

![API report dashboard](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/images/dashboard.png)

**Failure investigation** — Failed scenarios, steps, and assertions.

![Failed test investigation](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/images/failed.png)

**Request, response, and assertions** — Investigate captured API evidence.

![Request and assertion details](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/images/request-details.png)

## Key features

- **One HTML report per execution** with searchable Dashboard, Features,
  Scenarios, and Failed views.
- **API evidence:** HTTP methods, URLs, headers, bodies, status codes,
  response times, and available correlation details.
- **Execution details:** Multiple API calls per step, assertions, hooks,
  custom fixtures, parallel tests, and every retry attempt.
- **Investigation tools:** Request / Response / Assertions viewer, Copy as
  cURL, execution timeline, endpoint statistics, and retry comparison.
- **Response formats:** JSON, XML, HTML, plain text, CSV, and supported
  binary payload previews or downloads.
- **Offline viewing:** Self-contained HTML; existing project reporters remain
  available.

## Installation

In an existing compatible API automation project:

```bash
npm install --save-dev cucumber-playwright-api-html-report@2.0.0
```

## Quick setup

```bash
npx cucumber-playwright-api-html-report setup --dry-run
npx cucumber-playwright-api-html-report setup
```

Review and approve the proposed integration changes. Setup preserves your
existing test runner and reporters; no manual logging is required inside
individual test steps.

## Run your existing tests

Use your project's existing command. For example:

```bash
# Cucumber.js
npx cucumber-js

# Playwright Test
npx playwright test

# Playwright-BDD
npx bddgen
npx playwright test
```

Open the generated report in `reports/`. To undo the approved setup changes,
run `npx cucumber-playwright-api-html-report rollback`.

## Sample HTML report

**[Download the sample report](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/sample-report.html)**

Open the downloaded HTML in your browser to explore actual demonstration
requests, responses, assertions, failures, and retries.

## Compatibility

Supports **verified versions and configurations** of Cucumber.js,
Playwright Test, and Playwright-BDD with JavaScript or TypeScript on Windows,
Linux, and macOS. Not every framework version or custom client structure
is supported automatically.

See [tested compatibility](https://github.com/srenevasanks/cucumber-playwright-api-html-report/blob/main/docs/development/VERIFICATION.md)
and [capture options](https://github.com/srenevasanks/cucumber-playwright-api-html-report/blob/main/docs/capture.md).

## License

MIT
