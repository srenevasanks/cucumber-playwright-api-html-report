# Cucumber Playwright API HTML Report

A single, self-contained HTML report for **API automation using Cucumber.js and Playwright**. Review features, scenarios, steps, HTTP requests, responses, assertions and failures in one place.

[View npm package](https://www.npmjs.com/package/cucumber-playwright-api-html-report) · [Download sample HTML](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/sample-report.html)

## See the report

**Dashboard**

![Execution dashboard](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/images/dashboard.png)

**Request and response**

![Request details](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/images/request.png)

![Response details](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/images/response.png)

**Assertions**

![Assertion evidence](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/images/assertions.png)

[Download the sample report](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/main/docs/sample-report.html) and open it locally in a browser. It contains synthetic API test data and requires no server.

## Compatibility — read before installing

**Currently supported and tested:** Cucumber.js **13.3.x** running Playwright **1.65.x APIRequestContext** tests, on Node.js **24.11+ (24.x)**, with JavaScript or TypeScript. CommonJS and ESM support files are supported within this tested setup.

**Not currently supported:** `playwright-bdd` (including 9.2.x), Playwright Test runner-only projects, Playwright **1.56.x**, and older Cucumber.js versions. This package cannot be safely added to those projects without a separately developed and verified adapter. **Do not run automatic setup on an unsupported framework.**

This is a Cucumber.js reporter, **not** a universal reporter for every framework that uses `.feature` files. We are working to extend compatibility; no framework upgrades should be performed solely to install this reporter.

## Install and run (supported frameworks)

In an existing compatible Cucumber.js + Playwright API project:

```bash
npm install --save-dev cucumber-playwright-api-html-report
npx cucumber-playwright-api-html-report setup --dry-run
npx cucumber-playwright-api-html-report setup
npx cucumber-js --tags "@regression"
```

The dry run shows proposed integration changes. The setup command requires approval, automatically applies supported configuration/import changes, and keeps backups for rollback. **Installing the package alone does not capture HTTP requests.** You do not need to add reporter logging to individual test steps.

Open the generated report in `reports/`. **One Cucumber execution produces one consolidated HTML report**, with scenarios, steps, request/response details and available assertion evidence. Separate executions may produce their own historical reports.

To undo approved setup changes:

```bash
npx cucumber-playwright-api-html-report rollback
```

## What the report includes

- Cucumber feature, scenario, step, hook, retry and failure results.
- Actual captured Playwright API requests, responses and HTTP status codes.
- Supported real assertion evidence and links to related requests.
- Request/Response/Assertions viewer, sanitized Copy as cURL and light/dark themes.
- A self-contained, offline HTML file; no extra report files per scenario.

Unsupported assertion patterns retain their native test outcome but may not expose individual expected/actual values. API activity in global `BeforeAll`/`AfterAll` hooks is not automatically captured.

## Privacy

Sensitive credentials, tokens and configured secrets are redacted from captured evidence. Always review generated reports before sharing real API payloads. The bundled sample uses synthetic data.

## License

MIT
