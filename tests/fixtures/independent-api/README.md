# Independent API verification fixture

This is the existing normal seven-scenario Cucumber + Playwright TypeScript API project, copied from its pristine baseline. It contains no reporter imports, logging or manual attachments. The loopback HTTP server uses only synthetic demonstration credentials; no external account or secret is used. CI first executes this fixture without the reporter, then installs the packed artifact and applies automatic setup.
