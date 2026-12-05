# Playwright API HTML Report

One **self-contained HTML report** for API automation using Cucumber.js,
Playwright Test, or Playwright-BDD. Investigate an entire test execution
without switching between reports, logs, and individual API requests.

**One execution. One HTML report. Complete available API evidence.**

[View sample report](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/sample-report.html) ·
[Verified compatibility](https://github.com/srenevasanks/cucumber-playwright-api-html-report/blob/main/docs/development/VERIFICATION.md)

## Report screenshots

**Dashboard — execution summary, API statistics, and timeline**

![Execution dashboard](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/images/dashboard.png)

**Failures — find failed scenarios, steps, hooks, and assertions**

![Failure investigation](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/images/failed.png)

**API details — inspect the request, response, and linked assertions**

![Request, response, and assertion details](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/images/request-details.png)

[Download the sample HTML report](https://raw.githubusercontent.com/srenevasanks/cucumber-playwright-api-html-report/6c5681ff04434c4769228f1108fb8206a79bfd5f/docs/sample-report.html)
and open it directly in your browser. It uses demonstration data and works
offline.

## What you can investigate

- **Dashboard:** Scenario and assertion results, HTTP statuses, response
  times, execution timeline, and slow requests.
- **Features and Scenarios:** Every executed step and hook, multiple API
  calls, actual results, and execution order.
- **Failed:** Failed scenarios and attempts, failed assertions, and
  relevant request/response evidence.
- **Request / Response / Assertions:** HTTP method, URL, headers, body,
  status, duration, assertion values, and Copy as cURL.
- **Retries:** Keep every attempt and compare request, response, and
  assertion differences.
- **Response formats:** JSON, XML, HTML, text, CSV, and supported binary
  files, with appropriate viewing or download controls.
- **Hooks and parallel tests:** View available test, worker, and global
  evidence under the correct execution scope.

The report distinguishes an expected HTTP 4xx/5xx response from a failed
test or assertion. It never fabricates unavailable evidence.

### Previous page / Next page

The **Features**, **Scenarios**, and **Failed** views show up to 100 matching
records per page. Use **Next page** and **Previous page** to navigate.
Search and filters work across all matching records and return you to page
one. Pagination does not create extra HTML reports.

## Install and run

In an existing **compatible** Playwright API automation project:

```bash
npm install --save-dev cucumber-playwright-api-html-report@2.0.0
npx cucumber-playwright-api-html-report setup --dry-run
npx cucumber-playwright-api-html-report setup
```

Review and approve the proposed setup changes. Then run your **existing
test command**. For example:

```bash
# Cucumber.js
npx cucumber-js

# Playwright Test
npx playwright test

# Playwright-BDD (generate specifications first)
npx bddgen
npx playwright test
```

Open the resulting HTML file in `reports/`. The reporter produces one
consolidated current HTML file per execution, including hooks and retries.
Existing reporters remain configured.

To reverse the setup changes:

```bash
npx cucumber-playwright-api-html-report rollback
```

## Compatibility and capture settings

Supports **verified combinations** of Cucumber.js, Playwright Test,
Playwright-BDD, JavaScript/TypeScript, and CommonJS/ESM on Windows, Linux,
and macOS. Compatibility is not guaranteed for every version or custom
framework architecture.

See the [tested compatibility matrix](https://github.com/srenevasanks/cucumber-playwright-api-html-report/blob/main/docs/development/VERIFICATION.md)
and [capture settings, limits, and privacy options](https://github.com/srenevasanks/cucumber-playwright-api-html-report/blob/main/docs/capture.md).
Unsupported configurations are reported instead of silently modifying
your framework.

## License

MIT
