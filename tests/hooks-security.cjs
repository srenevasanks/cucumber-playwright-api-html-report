const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
(async () => {
  const { pathToFileURL } = require("node:url");
  const load = (f) =>
    import(pathToFileURL(path.resolve(__dirname, "../dist", f + ".js")).href);
  const { initializeHookScope, withHookScope, readHookScopes, addHookScopes } =
    await load("hook-scope");
  const { assertion } = await load("automatic-assertions");
  const { MessageCollector } = await load("model");
  const { projectPrivacy } = await load("project-policy");
  const policy = projectPrivacy(
    { secretValues: ["private-hook-secret"], maxRecords: 2 },
    [
      {
        metadata: {
          apiReport: {
            secretValues: ["project-only-private"],
            sensitiveKeys: ["businessAlias"],
          },
        },
      },
    ],
  );
  assert.deepEqual(policy.secretValues, [
    "private-hook-secret",
    "project-only-private",
  ]);
  assert.deepEqual(policy.sensitiveKeys, ["businessAlias"]);
  const { structuredConfiguration } = await load("structured-config");
  const configured = JSON.parse(
    structuredConfiguration(
      '{"default":{"format":["summary"],"require":["support/*.cjs"]},"smoke":{"tags":"@smoke"},"__proto__":{"tags":"@safe"}}',
      ".json",
    ),
  );
  assert.deepEqual(configured.default.require, ["support/*.cjs"]);
  assert.equal(configured.default.format[0], "summary");
  assert.equal(configured.smoke.tags, "@smoke");
  assert(Object.hasOwn(configured, "__proto__"));
  assert.equal({}.tags, undefined);
  assert.throws(
    () => structuredConfiguration('{"default":"--tags @smoke"}', ".json"),
    /CLI-string profiles/,
  );
  assert.throws(
    () => structuredConfiguration("default: &base {}\nsmoke: *base\n", ".yaml"),
    /Aliased YAML/,
  );
  assert(
    structuredConfiguration(
      "# original comment\ndefault: {}\n",
      ".yaml",
    ).includes("# original comment"),
  );
  const cwd = process.cwd(),
    old = process.env.API_REPORT_HOOK_RUN;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "api-hook-security-"));
  try {
    process.chdir(root);
    initializeHookScope(policy, true);
    let original;
    const returned = withHookScope(
      {
        name: "safe private-hook-secret project-only-private",
        phase: "GLOBAL_SETUP",
      },
      () => {
        for (let i = 0; i < 5; i++)
          assertion(
            undefined,
            "unit",
            () => 7,
            () => 7,
            (a, e) => assert.equal(a, e),
            "real equal",
          );
        original = Promise.resolve(42);
        return original;
      },
    );
    assert.equal(
      returned,
      original,
      "the runner receives the original callback Promise",
    );
    await returned;
    const hooks = readHookScopes();
    assert.equal(hooks.length, 1);
    assert.equal(hooks[0].assertions.length, 2);
    assert.equal(hooks[0].captureOmitted, 3);
    assert.equal(hooks[0].status, "PASSED");
    assert(!JSON.stringify(hooks).includes("private-hook-secret"));
    assert(!JSON.stringify(hooks).includes("project-only-private"));
    await withHookScope(
      { name: "second bounded callback", phase: "GLOBAL_TEARDOWN" },
      () => {
        for (let i = 0; i < 2; i++)
          assertion(
            undefined,
            "unit",
            () => 7,
            () => 7,
            (a, e) => assert.equal(a, e),
            "real equal",
          );
      },
    );
    const capped = new MessageCollector().finish();
    addHookScopes(capped, { maxRecords: 2 });
    assert.equal(
      capped.runHooks.flatMap((h) => h.assertions).length,
      2,
      "record cap covers all hook callbacks together",
    );
    assert(capped.summary.omitted >= 5);
    const byteCapped = new MessageCollector().finish();
    addHookScopes(byteCapped, { maxEvidenceBytes: 1 });
    assert.equal(
      byteCapped.runHooks.flatMap((h) => h.assertions).length,
      0,
      "byte cap covers combined hook evidence",
    );
    const dir = process.env.API_REPORT_HOOK_RUN,
      file = fs
        .readdirSync(dir)
        .find((f) => f !== "options.json" && f.endsWith(".json"));
    const data = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    data.records.unshift(null, { schema: "bad" });
    fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
    assert.equal(
      readHookScopes()[0].assertions.length,
      2,
      "malformed record cannot discard unrelated genuine evidence",
    );
    const model = new MessageCollector().finish();
    addHookScopes(model);
    assert.equal(model.scenarios.length, 0);
    assert.equal(model.runHooks.length, 2);
    assert.equal(model.summary.omitted, 3);
    assert(
      model.warnings.some((w) => w.includes("hook evidence records omitted")),
    );
    const { default: Reporter } = await load("playwright-reporter");
    const reporter = new Reporter({
      outputDirectory: path.join(root, "report-output"),
    });
    const nativeConfig = { projects: [] },
      suite = { allTests: () => [] };
    reporter.onBegin(nativeConfig, suite);
    const listeners = process.listenerCount("exit");
    reporter.onEnd({ status: "timedout", duration: 10, startTime: new Date() });
    assert.equal(
      process.listenerCount("exit"),
      listeners + 1,
      "one owned timeout finalizer",
    );
    await withHookScope(
      { name: "late cleanup", phase: "GLOBAL_TEARDOWN" },
      async () => {
        assertion(
          undefined,
          "unit",
          () => 7,
          () => 7,
          (a, e) => assert.equal(a, e),
          "real equal",
        );
      },
    );
    await reporter.onExit();
    const output = path.join(root, "report-output"),
      files = fs.readdirSync(output).filter((f) => f.endsWith(".html"));
    assert.equal(
      files.length,
      1,
      "refresh does not create another execution report",
    );
    const html = fs.readFileSync(path.join(output, files[0]), "utf8");
    assert(
      html.includes("late cleanup"),
      "cleanup arriving after onEnd is retained",
    );
    reporter.onBegin(nativeConfig, suite);
    assert.equal(
      process.listenerCount("exit"),
      listeners,
      "subsequent lifecycle removes its own finalizer",
    );
    process.env.API_REPORT_HOOK_RUN = path.join(root, "outside");
    assert.throws(() => readHookScopes(), /Invalid hook evidence coordinate/);
    initializeHookScope({}, true);
    const { wrapRunHook } = await load("hook-scope");
    const value = { unchanged: true };
    const sync = wrapRunHook(
      function () {
        return value;
      },
      { name: "sync arity", phase: "GLOBAL_SETUP" },
    );
    assert.equal(
      sync(() => assert.fail("unused SDK completion argument")),
      value,
    );
    let complete,
      completed = 0;
    wrapRunHook(
      function (done) {
        complete = done;
      },
      { name: "callback A", phase: "GLOBAL_SETUP" },
    )(() => completed++);
    await withHookScope({ name: "callback B", phase: "GLOBAL_SETUP" }, () => {
      complete();
      assertion(
        undefined,
        "unit",
        () => 7,
        () => 7,
        (a, e) => assert.equal(a, e),
        "real equal",
      );
    });
    assert.equal(completed, 1);
    const completedHooks = readHookScopes();
    assert.equal(
      completedHooks.find((h) => h.scopeName === "sync arity").status,
      "PASSED",
      "SDK trailing callback does not make a synchronous hook asynchronous",
    );
    assert.equal(
      completedHooks.find((h) => h.scopeName === "callback A").status,
      "PASSED",
    );
    assert.equal(
      completedHooks.find((h) => h.scopeName === "callback B").assertions
        .length,
      1,
      "A completion cannot close B context",
    );
    for (const thrown of [undefined, null, false, 0, ""]) {
      let caught = false;
      try {
        withHookScope(
          { name: "primitive " + String(thrown), phase: "GLOBAL_SETUP" },
          () => {
            throw thrown;
          },
        );
      } catch (error) {
        caught = true;
        assert.equal(error, thrown);
      }
      assert(caught);
    }
    assert(
      readHookScopes()
        .filter((h) => h.scopeName.startsWith("primitive "))
        .every((h) => h.status === "FAILED"),
    );
    const { currentRecorder } = await load("runtime-scope");
    withHookScope(
      { name: "unavailable operands", phase: "GLOBAL_SETUP" },
      () => {
        currentRecorder().unavailable("soft-assertion-outcome-unavailable");
        currentRecorder().unavailable("private-warning-must-not-persist");
      },
    );
    const warningsModel = new MessageCollector().finish();
    addHookScopes(warningsModel);
    assert(
      warningsModel.warnings.some((w) => w.includes("public outcome counter")),
    );
    assert(
      !JSON.stringify(warningsModel).includes(
        "private-warning-must-not-persist",
      ),
    );
    const warningsHook = readHookScopes().find(
      (h) => h.scopeName === "unavailable operands",
    );
    assert.equal(
      warningsHook.assertions.length,
      0,
      "unavailable outcomes do not invent assertions",
    );
    assert.equal(warningsHook.captureWarnings.length, 2);
    const { withFixtureInfoScope } = await load("execution-scope");
    const fixtureFailure = new Error(
      "Test is skipped: this is an ordinary user error",
    );
    const fixturePromise = Promise.reject(fixtureFailure);
    const fixtureResult = withFixtureInfoScope(
      { workerIndex: 31 },
      () => Promise.resolve(),
      () => fixturePromise,
      { name: "unknown fixture control", phase: "WORKER_FIXTURE" },
    );
    assert.equal(
      fixtureResult,
      fixturePromise,
      "fixture Promise identity retained",
    );
    await assert.rejects(fixtureResult, (e) => e === fixtureFailure);
    assert.equal(
      readHookScopes().find((h) => h.scopeName === "unknown fixture control")
        .status,
      "FAILED",
      "a skip-looking message alone cannot reclassify a fixture failure",
    );
    console.log(
      "Hook journal privacy, bounded omissions, malformed record isolation, true run scope, coordinate validation: PASSED",
    );
  } finally {
    process.chdir(cwd);
    if (old === undefined) delete process.env.API_REPORT_HOOK_RUN;
    else process.env.API_REPORT_HOOK_RUN = old;
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
