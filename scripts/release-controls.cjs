const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const repository = "srenevasanks/cucumber-playwright-api-html-report";
const name = "cucumber-playwright-api-html-report";
const version = "2.0.0";
const filename = `${name}-${version}.tgz`;
const registry = "https://registry.npmjs.org";
const digest = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
function npm(args, options = {}) {
  const cli =
    process.env.npm_execpath ||
    (process.platform === "win32"
      ? path.join(
          path.dirname(process.execPath),
          "node_modules/npm/bin/npm-cli.js",
        )
      : undefined);
  return execFileSync(
    cli ? process.execPath : "npm",
    cli ? [cli, ...args] : args,
    { encoding: "utf8", ...options },
  );
}
function authorize(env) {
  assert.equal(env.GITHUB_REPOSITORY, repository, "Unexpected repository");
  assert.equal(
    env.REPOSITORY_PRIVATE,
    "false",
    "Public repository required for provenance",
  );
  assert.match(env.GITHUB_SHA, /^[a-f0-9]{40}$/, "Full source SHA required");
  assert.match(env.GITHUB_REF, /^refs\/heads\//, "Branch execution required");
  if (env.GITHUB_EVENT_NAME === "workflow_run") return false;
  assert.equal(
    env.GITHUB_EVENT_NAME,
    "workflow_dispatch",
    "Manual execution required",
  );
  assert.equal(
    env.RELEASE_SHA,
    env.GITHUB_SHA,
    "Approval/validation must name this exact source SHA",
  );
  assert(
    ["validate", "publish"].includes(env.RELEASE_OPERATION),
    "Unknown operation",
  );
  if (env.RELEASE_OPERATION === "validate") return false;
  assert.equal(
    env.RELEASE_CONFIRM,
    "PUBLISH-2.0.0",
    "Fresh explicit confirmation required",
  );
  assert.equal(env.GITHUB_REF, "refs/heads/main", "Publish only from main");
  return true;
}
function checkRuntime(nodeVersion, npmVersion, runnerEnvironment) {
  assert.equal(nodeVersion, "v24.11.1", "Use the verified pinned Node release");
  assert.equal(
    npmVersion.trim(),
    "11.15.0",
    "Use pinned OIDC-capable npm 11.15.0",
  );
  assert.equal(
    runnerEnvironment,
    "github-hosted",
    "Trusted Publishing requires a genuine hosted runner",
  );
}
async function unpublished(fetcher = fetch) {
  const response = await fetcher(`${registry}/${name}/${version}`, {
    signal: AbortSignal.timeout(30000),
    headers: { "cache-control": "no-cache" },
  });
  if (response.status === 404) return;
  if (response.ok)
    throw Error(
      "Version 2.0.0 already exists; immutable versions cannot be republished",
    );
  throw Error(
    `Cannot establish unpublished state: registry HTTP ${response.status}`,
  );
}
function compatibility(run, response, sha) {
  assert.equal(run.head_sha, sha, "Compatibility source mismatch");
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, "success");
  assert.equal(response.total_count, 55, "All 55 jobs required");
  assert.equal(response.jobs.length, 55, "Complete job listing required");
  assert(
    response.jobs.every(
      (job) => job.status === "completed" && job.conclusion === "success",
    ),
  );
  assert.equal(new Set(response.jobs.map((job) => job.name)).size, 55);
  assert.equal(response.jobs.filter((job) => job.name === "quality").length, 1);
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
  const cells = response.jobs
    .filter((job) => job.name !== "quality")
    .map((job) => {
      const match =
        /^consumers \((ubuntu-24\.04|windows-latest|macos-latest), (22\.21\.1|24\.11\.1), ([\w-]+),/.exec(
          job.name,
        );
      assert(match && ids.includes(match[3]), "Unexpected compatibility cell");
      return match.slice(1).join("|");
    });
  assert.equal(new Set(cells).size, 54);
  return {
    status: "PASSED",
    sourceSha: sha,
    runId: run.id,
    url: run.html_url,
    jobs: 55,
    consumerCells: 54,
  };
}
function gh(endpoint) {
  return JSON.parse(
    execFileSync("gh", ["api", endpoint], { encoding: "utf8" }),
  );
}
function artifact(dir, sha) {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(dir, "release-manifest.json"), "utf8"),
  );
  assert.equal(manifest.sourceSha, sha, "Artifact source mismatch");
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, version);
  assert.equal(manifest.filename, filename);
  assert.equal(
    manifest.sha256,
    digest(path.join(dir, filename)),
    "Artifact digest mismatch",
  );
  const ci = JSON.parse(
    fs.readFileSync(path.join(dir, "compatibility.json"), "utf8"),
  );
  assert.equal(ci.sourceSha, sha);
  assert.equal(ci.status, "PASSED");
  assert.equal(ci.jobs, 55);
  assert.equal(ci.consumerCells, 54);
  assert.equal(manifest.compatibilityRunId, ci.runId);
  return manifest;
}
async function main() {
  const [command, target, evidence] = process.argv.slice(2);
  if (command === "authorize") {
    const permitted = authorize(process.env);
    if (process.env.GITHUB_OUTPUT)
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `permitted=${permitted}\n`);
    console.log(
      permitted
        ? "Exact main commit explicitly authorized"
        : "Validation only: standing approval files and CI completion do not authorize publication",
    );
  } else if (command === "runtime") {
    checkRuntime(
      process.version,
      npm(["--version"]),
      process.env.RELEASE_RUNNER_ENVIRONMENT,
    );
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    assert.equal(pkg.name, name);
    assert.equal(pkg.version, version);
    assert.equal(
      pkg.repository.url,
      `git+https://github.com/${repository}.git`,
    );
    console.log(
      "Verified Node 24.11.1, npm 11.15.0, GitHub-hosted runner and release metadata",
    );
  } else if (command === "unpublished") {
    await unpublished();
    console.log("Registry confirms version is absent (HTTP 404)");
  } else if (command === "compatibility") {
    const sha = process.env.GITHUB_SHA;
    assert.match(sha, /^[a-f0-9]{40}$/);
    const listing = gh(
      `repos/${repository}/actions/workflows/universal-api-verification.yml/runs?head_sha=${sha}&status=completed&per_page=100`,
    );
    const run = listing.workflow_runs.find(
      (r) =>
        r.status === "completed" &&
        r.conclusion === "success" &&
        r.head_sha === sha,
    );
    assert(
      run,
      "BLOCKED: complete successful compatibility workflow required on this exact commit",
    );
    const result = compatibility(
      run,
      gh(`repos/${repository}/actions/runs/${run.id}/jobs?per_page=100`),
      sha,
    );
    fs.writeFileSync(target, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } else if (command === "current-main") {
    assert.equal(
      gh(`repos/${repository}/commits/main`).sha,
      process.env.GITHUB_SHA,
      "Refuse stale main revision",
    );
  } else if (command === "manifest") {
    const ci = JSON.parse(fs.readFileSync(evidence, "utf8"));
    assert.equal(ci.sourceSha, process.env.GITHUB_SHA);
    assert.equal(ci.status, "PASSED");
    fs.writeFileSync(
      path.join(target, "release-manifest.json"),
      JSON.stringify(
        {
          name,
          version,
          filename,
          sourceSha: process.env.GITHUB_SHA,
          sha256: digest(path.join(target, filename)),
          compatibilityRunId: ci.runId,
          node: process.version,
          npm: npm(["--version"]).trim(),
        },
        null,
        2,
      ),
    );
  } else if (command === "artifact") {
    artifact(target, process.env.GITHUB_SHA);
    console.log(
      "Exact validated tarball digest and compatibility evidence verified",
    );
  } else throw Error("Unknown release-control command");
}
module.exports = {
  authorize,
  checkRuntime,
  unpublished,
  compatibility,
  artifact,
  npm,
  digest,
  name,
  version,
  filename,
  repository,
  registry,
};
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
