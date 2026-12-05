const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const YAML = require("yaml");
const {
  authorize,
  checkRuntime,
  unpublished,
  compatibility,
  artifact,
  digest,
  filename,
  repository,
} = require("../scripts/release-controls.cjs");
const {
  presentation,
  assets,
  assetPath,
  publicMetadata,
} = require("../scripts/verify-release-presentation.cjs");
(async () => {
  const sha = "a".repeat(40);
  const base = {
    GITHUB_REPOSITORY: repository,
    REPOSITORY_PRIVATE: "false",
    GITHUB_SHA: sha,
    GITHUB_REF: "refs/heads/main",
    GITHUB_EVENT_NAME: "workflow_dispatch",
    RELEASE_OPERATION: "validate",
    RELEASE_SHA: sha,
    RELEASE_CONFIRM: "",
  };
  assert.equal(authorize(base), false);
  assert.equal(authorize({ ...base, RELEASE_CONFIRM: "PUBLISH-2.0.0" }), false);
  assert.equal(
    authorize({
      ...base,
      GITHUB_EVENT_NAME: "workflow_run",
      RELEASE_OPERATION: "publish",
      RELEASE_CONFIRM: "PUBLISH-2.0.0",
    }),
    false,
    "Standing approval and successful CI cannot publish",
  );
  const approved = {
    ...base,
    RELEASE_OPERATION: "publish",
    RELEASE_CONFIRM: "PUBLISH-2.0.0",
  };
  assert.equal(authorize(approved), true);
  for (const change of [
    { RELEASE_CONFIRM: "" },
    { RELEASE_SHA: "b".repeat(40) },
    { GITHUB_REF: "refs/heads/feature" },
    { GITHUB_REF: "refs/tags/v2.0.0" },
    { REPOSITORY_PRIVATE: "true" },
    { GITHUB_REPOSITORY: "other/repository" },
    { GITHUB_EVENT_NAME: "pull_request" },
    { RELEASE_OPERATION: "other" },
  ])
    assert.throws(() => authorize({ ...approved, ...change }));
  checkRuntime("v24.11.1", "11.15.0\n", "github-hosted");
  assert.throws(() => checkRuntime("v24.11.1", "11.4.0", "github-hosted"));
  assert.throws(() => checkRuntime("v24.11.1", "11.15.0", "self-hosted"));
  assert.throws(() => checkRuntime("v20.0.0", "11.15.0", "github-hosted"));
  await unpublished(async () => ({ status: 404, ok: false }));
  for (const status of [200, 401, 403, 429, 500, 503])
    await assert.rejects(
      unpublished(async () => ({ status, ok: status === 200 })),
    );
  await assert.rejects(
    unpublished(async () => {
      throw Error("Network unavailable");
    }),
  );
  const ids = [
    "pw156-js-cjs",
    "pw165-ts-esm",
    "pw160-js-esm",
    "cucumber12-js-esm",
    "cucumber13-ts-cjs",
    "cucumber124-ts-esm-yaml",
    "bdd8-ts-cjs-custom",
    "bdd9-js-esm",
    "bdd90-ts-esm",
  ];
  const jobs = [
    { name: "quality", status: "completed", conclusion: "success" },
  ];
  for (const os of ["ubuntu-24.04", "windows-latest", "macos-latest"])
    for (const node of ["22.21.1", "24.11.1"])
      for (const id of ids)
        jobs.push({
          name: `consumers (${os}, ${node}, ${id}, fixture)`,
          status: "completed",
          conclusion: "success",
        });
  const run = {
    head_sha: sha,
    status: "completed",
    conclusion: "success",
    id: 1,
    html_url: "https://github.com/example/actions/runs/1",
  };
  const evidence = compatibility(run, { total_count: 55, jobs }, sha);
  assert.equal(evidence.consumerCells, 54);
  assert.throws(() =>
    compatibility(
      { ...run, head_sha: "b".repeat(40) },
      { total_count: 55, jobs },
      sha,
    ),
  );
  assert.throws(() =>
    compatibility(run, { total_count: 54, jobs: jobs.slice(0, 54) }, sha),
  );
  for (const conclusion of ["skipped", "cancelled", "failure", null])
    assert.throws(() =>
      compatibility(
        run,
        {
          total_count: 55,
          jobs: [{ ...jobs[0], conclusion }, ...jobs.slice(1)],
        },
        sha,
      ),
    );
  assert.throws(() =>
    compatibility(
      run,
      { total_count: 55, jobs: [jobs[0], jobs[1], ...jobs.slice(1, 54)] },
      sha,
    ),
  );
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "release-guards-"));
  fs.writeFileSync(
    path.join(temporary, filename),
    "validated fixture tar bytes",
  );
  fs.writeFileSync(
    path.join(temporary, "compatibility.json"),
    JSON.stringify(evidence),
  );
  const manifest = {
    name: "cucumber-playwright-api-html-report",
    version: "2.0.0",
    filename,
    sourceSha: sha,
    sha256: digest(path.join(temporary, filename)),
    compatibilityRunId: 1,
  };
  fs.writeFileSync(
    path.join(temporary, "release-manifest.json"),
    JSON.stringify(manifest),
  );
  artifact(temporary, sha);
  assert.throws(() => artifact(temporary, "b".repeat(40)));
  fs.appendFileSync(path.join(temporary, filename), "tampered");
  assert.throws(() => artifact(temporary, sha));
  const readme = fs.readFileSync("README.md", "utf8");
  const links = presentation(readme);
  assert.equal(links.screenshots.length, 3);
  assert.throws(() =>
    presentation(readme + "\n![extra](https://example.com/fourth.png)"),
  );
  assert.throws(() => presentation(readme.replace(/!\[[^\]]*\]\([^)]*\)/, "")));
  assert.throws(() => assetPath("https://example.com/docs/sample-report.html"));
  const localAssets = async (url) => ({
    ok: true,
    arrayBuffer: async () => fs.readFileSync(assetPath(url)),
  });
  assert.equal(
    (await assets(readme, process.cwd(), localAssets)).assetsMatchSource,
    true,
  );
  await assert.rejects(
    assets(readme, process.cwd(), async () => ({ ok: false, status: 404 })),
  );
  await assert.rejects(
    assets(readme, process.cwd(), async () => ({
      ok: true,
      arrayBuffer: async () => Buffer.from("not an approved PNG"),
    })),
  );
  const registryRecord = {
    versions: { "2.0.0": { version: "2.0.0" } },
    "dist-tags": { latest: "2.0.0" },
    readme,
  };
  const registry = (record) => async () => ({
    ok: true,
    arrayBuffer: async () => Buffer.from(JSON.stringify(record)),
  });
  assert.equal(
    (await publicMetadata(readme, registry(registryRecord), 1, 0)).version,
    "2.0.0",
  );
  await assert.rejects(
    publicMetadata(
      readme,
      registry({ ...registryRecord, readme: "outdated" }),
      1,
      0,
    ),
  );
  await assert.rejects(
    publicMetadata(
      readme,
      registry({ ...registryRecord, "dist-tags": { latest: "1.0.1" } }),
      1,
      0,
    ),
  );
  const source = fs.readFileSync(".github/workflows/npm-release.yml", "utf8"),
    workflow = YAML.parse(source);
  assert(
    !/NPM_TOKEN|NODE_AUTH_TOKEN/.test(source),
    "No token dependency or fallback",
  );
  assert.equal(
    workflow.on.workflow_dispatch.inputs.operation.default,
    "validate",
  );
  assert.equal(workflow.concurrency.group, "npm-release-v2.0.0");
  assert.equal(workflow.concurrency["cancel-in-progress"], false);
  assert.equal(workflow.permissions["id-token"], undefined);
  assert.equal(workflow.jobs.validate.permissions?.["id-token"], undefined);
  const publish = workflow.jobs.publish;
  assert.equal(publish.environment, "npm-publish");
  assert.equal(publish.permissions["id-token"], "write");
  assert(publish.if.includes("github.event_name == 'workflow_dispatch'"));
  assert(
    publish.if.includes(
      "needs.release-authorization.outputs.permitted == 'true'",
    ),
  );
  assert(publish.needs.includes("validate"));
  for (const job of Object.values(workflow.jobs)) {
    assert.equal(job["runs-on"], "ubuntu-24.04");
    for (const step of job.steps)
      if (step.uses) {
        assert.match(step.uses, /@[a-f0-9]{40}$/);
        if (step.uses.startsWith("actions/setup-node@")) {
          assert.equal(step.with["node-version"], "24.11.1");
          assert.equal(step.with["package-manager-cache"], false);
          assert.equal(step.with["registry-url"], undefined);
          assert.equal(step.with.cache, undefined);
        }
      }
  }
  assert.equal(
    Object.values(workflow.jobs)
      .flatMap((j) => j.steps)
      .filter((s) => /^npm publish /.test(s.run || "")).length,
    1,
  );
  console.log(
    "Release guards PASSED: explicit SHA/main approval, validation-only default, OIDC isolation, duplicate/network denial, exact 55-cell gate, artifact tampering, README/three images/sample and publication-parity failures",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
