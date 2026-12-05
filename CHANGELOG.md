# Changelog

## 2.0.0 — General-availability candidate (unpublished)

- Adds independent adapters for native Playwright Test and Playwright-BDD alongside Cucumber.js.
- Captures actual API calls and supported assertions in scenario, step, suite, global and worker scopes, including custom fixtures and setup-returned cleanup.
- Preserves original execution results, retries, existing reporters and client response identity. Hook skips and failures remain distinct; aborted callbacks retain honest completion status.
- Provides reviewed automatic setup with backups, configuration validation, idempotence and protected rollback, without forced framework upgrades.
- Generates one consolidated offline execution report, with native blob-shard consolidation and sanitized hook companions.
- Preserves other reporters' HTML files in shared output folders; archives only positively identified output from this package.
- Expands independent tarball verification to nine exact framework/source/module combinations across Windows, Linux and macOS on two Node.js versions. Release acceptance requires the complete workflow for the reviewed commit.
- Includes genuine diagnostic screenshots and a downloadable API report. The approved report layout and themes are preserved.

- Adds chronological investigation, first recorded failure evidence, endpoint statistics and request/response/assertion retry comparisons.
- Captures complete text formats within configurable budgets, raw sanitized content, duplicate response headers, binary byte downloads and multipart fields/files.
- Preserves public native assertion/SDK substeps and provides POSIX/PowerShell cURL with safe literal request bodies.

### Migration

Text/binary API body capture is now automatic. Use the body flags to retain an omission-only policy where required. Capture limits and privacy transformations are explicit. Setup must be regenerated through rollback/setup when moving from an earlier candidate integration.

Node.js 22.12+ within 22.x, or 24.x, is required. Earlier generated integrations must be rolled back with their original backups before setting up this version. Review the exact compatibility matrix and capture boundaries in the README. The package and CLI names remain `cucumber-playwright-api-html-report`.

## 1.0.1 — 2026-11-28

Published documentation update for the Cucumber.js reporter. Reporter runtime behavior was unchanged.

## 1.0.0 — 2026-11-28

Initial published Cucumber.js + Playwright API reporter, with offline execution reporting, supported assertion evidence, automatic setup and rollback. Independent installation was verified on Windows, Linux and macOS.

Earlier published registry versions remain unchanged; 2.0.0 is an unpublished candidate for the broader multi-framework product.
