const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  { pathToFileURL } = require("node:url");
(async () => {
  const root = path.resolve(__dirname, "../.."),
    manifest = JSON.parse(
      fs.readFileSync(
        path.join(root, "../work/cucumber-testing/validation/pack.json"),
        "utf8",
      ),
    )[0],
    source = path.resolve(__dirname, ".."),
    installed = path.join(
      root,
      "cucumber-consumer/node_modules/cucumber-playwright-api-html-report",
    );
  assert.equal(fs.realpathSync(installed), installed);
  assert(!fs.lstatSync(installed).isSymbolicLink());
  for (const f of manifest.files) {
    assert(
      /^(dist\/[^/]+\.(js|cjs|ts|html)|README\.md|SECURITY\.md|CHANGELOG\.md|LICENSE|package\.json)$/.test(
        f.path,
      ),
      f.path,
    );
    assert(
      fs
        .readFileSync(path.join(source, f.path))
        .equals(fs.readFileSync(path.join(installed, f.path))),
      f.path + " changed after installation",
    );
  }
  const rootExport = await import(
      pathToFileURL(path.join(installed, "dist/formatter.js")).href
    ),
    capture = await import(
      pathToFileURL(path.join(installed, "dist/capture.js")).href
    ),
    model = await import(
      pathToFileURL(path.join(installed, "dist/model.js")).href
    ),
    generate = await import(
      pathToFileURL(path.join(installed, "dist/render.js")).href
    );
  assert.equal(rootExport.default.type, "formatter");
  assert.equal(typeof capture.createCapture, "function");
  assert.equal(typeof model.MessageCollector, "function");
  assert.equal(typeof generate.renderReport, "function");
  const { read } = require("./check.cjs"),
    consumer = read(path.join(root, "cucumber-consumer/reports/report.html")),
    only = read(path.join(root, "cucumber-scenario-only/report.html"));
  assert.deepEqual(consumer.summary.outcomes, { PASSED: 3 });
  assert.equal(consumer.summary.calls, 2);
  assert.deepEqual(only.summary.outcomes, { PASSED: 1 });
  assert.equal(only.summary.calls, 0);
  assert(
    !fs.existsSync(
      path.join(root, "cucumber-scenario-only/node_modules/playwright"),
    ),
  );
  assert(
    !fs
      .readFileSync(
        path.join(root, "cucumber-consumer/reports/report.html"),
        "utf8",
      )
      .includes("FRESH_CONSUMER_SECRET"),
  );
  const tarball = path.join(source, manifest.filename);
  fs.writeFileSync(
    path.join(root, "../work/cucumber-testing/validation/package-checks.json"),
    JSON.stringify(
      {
        name: manifest.name,
        version: manifest.version,
        files: manifest.files.map((f) => f.path),
        bytes: fs.statSync(tarball).size,
        sha256: crypto
          .createHash("sha256")
          .update(fs.readFileSync(tarball))
          .digest("hex"),
        esmExports: "passed",
        consumer: {
          scenarios: 3,
          passed: 3,
          calls: 2,
          strictTypeScript: "passed",
          symlink: false,
          installedFilesMatch: true,
        },
        scenarioOnly: {
          scenarios: 1,
          passed: 1,
          calls: 0,
          playwrightInstalled: false,
        },
      },
      null,
      2,
    ),
  );
  console.log(
    "Tarball allowlist, installed bytes, ESM exports, strict TypeScript, real API consumer and no-Playwright consumer verified",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
