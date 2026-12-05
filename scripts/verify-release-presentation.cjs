const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");
const { execFileSync } = require("node:child_process");
const {
  npm,
  digest,
  name,
  version,
  repository,
  registry,
} = require("./release-controls.cjs");
const normalized = (text) => text.replace(/\r\n/g, "\n").trim();
function presentation(readme) {
  const screenshots = [
    ...readme.matchAll(/!\[[^\]]*\]\((https:\/\/[^\s)]+)\)/g),
  ].map((m) => m[1]);
  assert.equal(
    screenshots.length,
    3,
    "README must contain exactly three report screenshots",
  );
  assert.equal(
    new Set(screenshots).size,
    3,
    "Screenshot URLs must be distinct",
  );
  const samples = [
    ...readme.matchAll(
      /(?<!!)\[[^\]]*\]\((https:\/\/[^\s)]*sample-report\.html)\)/g,
    ),
  ].map((m) => m[1]);
  assert.equal(samples.length, 1, "Exactly one sample HTML link required");
  return { screenshots, sample: samples[0] };
}
async function bytes(url, fetcher = fetch) {
  const response = await fetcher(url, {
    signal: AbortSignal.timeout(30000),
    headers: { "cache-control": "no-cache" },
  });
  assert(response.ok, `${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
function assetPath(url) {
  const parsed = new URL(url);
  assert.equal(
    parsed.origin,
    "https://raw.githubusercontent.com",
    "Use repository-owned raw assets",
  );
  const prefix = `/${repository}/`;
  assert(parsed.pathname.startsWith(prefix));
  const parts = parsed.pathname.slice(prefix.length).split("/");
  assert(
    parts.length >= 3 &&
      (parts[0] === "main" || /^[a-f0-9]{40}$/.test(parts[0])),
  );
  const relative = parts.slice(1).join("/");
  assert(
    /^docs\/(?:images\/[\w.-]+\.png|sample-report\.html)$/.test(relative),
    "Unexpected presentation asset path",
  );
  return relative;
}
async function assets(readme, sourceRoot, fetcher = fetch) {
  const links = presentation(readme);
  for (const url of links.screenshots) {
    const relative = assetPath(url);
    const content = await bytes(url, fetcher);
    assert(
      content
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      "Screenshot must be a genuine PNG",
    );
    assert(content.length > 1000);
    assert(
      content.equals(fs.readFileSync(path.join(sourceRoot, relative))),
      "Public screenshot differs from the approved source asset",
    );
  }
  const sample = await bytes(links.sample, fetcher);
  assert.equal(
    normalized(sample.toString("utf8")),
    normalized(
      fs.readFileSync(path.join(sourceRoot, assetPath(links.sample)), "utf8"),
    ),
    "Public sample differs from source (apart from checkout line endings)",
  );
  assert(
    /<script\b[^>]*id=["']report-data["']/i.test(sample.toString("utf8")),
    "Sample link must return the actual report HTML",
  );
  return {
    screenshotCount: 3,
    screenshots: links.screenshots,
    sampleHtml: links.sample,
    assetsMatchSource: true,
  };
}
async function publicMetadata(
  readme,
  fetcher = fetch,
  attempts = 24,
  delay = 10000,
) {
  let problem;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const record = JSON.parse(
        (await bytes(`${registry}/${name}`, fetcher)).toString("utf8"),
      );
      const release = record.versions?.[version];
      assert.equal(
        release?.version,
        version,
        "Published version not visible yet",
      );
      assert.equal(
        record["dist-tags"]?.latest,
        version,
        "Public latest tag mismatch",
      );
      assert.equal(
        normalized(record.readme),
        normalized(readme),
        "Public npm README differs from exact GitHub source",
      );
      return release;
    } catch (error) {
      problem = error;
    }
    if (attempt < attempts - 1)
      await new Promise((resolve) => setTimeout(resolve, delay));
  }
  throw problem;
}
async function cleanInstallation(sourceReadme, metadata) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "npm-release-public-"));
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({
      name: "public-release-check",
      version: "1.0.0",
      private: true,
    }),
  );
  npm(
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--save-dev",
      "@cucumber/cucumber@13.3.0",
      "playwright@1.65.1",
      `${name}@${version}`,
      `--registry=${registry}`,
      "--prefer-online",
    ],
    { cwd: root, stdio: "pipe" },
  );
  const installed = path.join(root, "node_modules", name);
  const pkg = JSON.parse(
    fs.readFileSync(path.join(installed, "package.json"), "utf8"),
  );
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, version);
  assert.equal(
    normalized(fs.readFileSync(path.join(installed, "README.md"), "utf8")),
    normalized(sourceReadme),
  );
  const lock = JSON.parse(
    fs.readFileSync(path.join(root, "package-lock.json"), "utf8"),
  );
  assert.equal(
    lock.packages[`node_modules/${name}`].integrity,
    metadata.dist.integrity,
    "Installed public integrity mismatch",
  );
  const local = createRequire(path.join(root, "package.json"));
  assert.equal(typeof local(`${name}/capture`).createCapture, "function");
  assert.equal(
    typeof (
      await import(
        pathToFileURL(path.join(installed, "dist", "capture.js")).href
      )
    ).createCapture,
    "function",
  );
  const help = execFileSync(
    process.execPath,
    [path.join(installed, "dist", "cli.js"), "--help"],
    { cwd: root, encoding: "utf8" },
  );
  assert(
    help.includes("setup") && help.includes("rollback"),
    "Public CLI not functional",
  );
  return {
    status: "PASSED",
    registryInstall: true,
    version,
    integrity: metadata.dist.integrity,
    commonjs: true,
    esm: true,
    cli: true,
    readmeParity: true,
  };
}
async function main() {
  const [mode, output] = process.argv.slice(2);
  assert(["preflight", "published"].includes(mode));
  const root = path.resolve(__dirname, ".."),
    sha = process.env.GITHUB_SHA;
  assert.match(sha, /^[a-f0-9]{40}$/);
  const source = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const githubReadme = (
    await bytes(
      `https://raw.githubusercontent.com/${repository}/${sha}/README.md`,
    )
  ).toString("utf8");
  assert.equal(
    normalized(githubReadme),
    normalized(source),
    "Local README differs from exact GitHub commit",
  );
  const result = {
    status: "PASSED",
    mode,
    sourceSha: sha,
    githubReadmeParity: true,
    ...(await assets(source, root)),
  };
  if (mode === "published") {
    const metadata = await publicMetadata(source);
    result.publicVersion = metadata.version;
    result.publicNpmReadmeParity = true;
    result.cleanInstallation = await cleanInstallation(source, metadata);
    result.localReadmeSha256 = digest(path.join(root, "README.md"));
  } else
    result.publication =
      "NOT ATTEMPTED; registry OIDC authentication and public installation remain unverified until approved publication";
  fs.writeFileSync(output, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
module.exports = {
  normalized,
  presentation,
  assets,
  assetPath,
  publicMetadata,
  cleanInstallation,
};
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
