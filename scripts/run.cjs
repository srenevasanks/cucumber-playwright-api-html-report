const fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
const { createServer } = require("./server.cjs");
const root = path.resolve(__dirname, "..");
exports.run = async function (name, extra = {}) {
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://127.0.0.1:" + server.address().port;
  const artifacts = path.resolve(
    root,
    "../../work/cucumber-testing/runs",
    name,
  );
  const out = extra.validation ? artifacts : path.join(root, "reports");
  fs.mkdirSync(artifacts, { recursive: true });
  fs.mkdirSync(out, { recursive: true });
  const previousReports = new Set(
    fs.readdirSync(out).filter((n) => n.endsWith(".html")),
  );
  const tags =
    extra.tags ??
    "@" +
      (name === "mixed"
        ? "comprehensive"
        : name.startsWith("global")
          ? "global"
          : name);
  const cli = path.resolve(
    path.dirname(require.resolve("@cucumber/cucumber")),
    "../bin/cucumber.js",
  );
  const args = [
    cli,
    "--profile",
    "validation",
    "--tags",
    tags,
    "--parallel",
    String(extra.workers ?? 2),
    "--retry",
    String(extra.retry ?? (["diagnostic", "mixed"].includes(name) ? 1 : 0)),
    "--format",
    "summary",
    "--format",
    extra.validation
      ? "./dist/formatter.js:" +
        path.relative(root, out).replaceAll("\\", "/") +
        "/report.html"
      : "./dist/formatter.js",
    "--format",
    "message:" +
      path.relative(root, artifacts).replaceAll("\\", "/") +
      "/messages.ndjson",
    ...(extra.validation && process.env.REPORTER_SINGLE_HTML !== "1"
      ? [
          "--format",
          "html:" +
            path.relative(root, artifacts).replaceAll("\\", "/") +
            "/official.html",
        ]
      : []),
    "--world-parameters",
    JSON.stringify({ artifactsDir: artifacts }),
    "--format-options",
    JSON.stringify({
      apiReport: {
        ...(extra.validation
          ? {}
          : {
              outputDirectory: "reports",
              effectiveTagExpression: tags,
              tagExpressionSource:
                "Local runner supplies the exact --tags argument to Cucumber",
            }),
        diagnosticErrorMessages: name === "mixed",
        project: "Local API demonstration",
        environment: "Loopback",
        safeBodyKeys: ["name", "status", "value", "note"],
        secretValues: [
          "SYNTHETIC_LABEL_SECRET",
          "SYNTHETIC_QUERY_SECRET",
          "SYNTHETIC_TEXT_SECRET",
          "SYNTHETIC_BODY_SECRET",
          "SYNTHETIC_TOKEN_SECRET",
          "SYNTHETIC_COOKIE_SECRET",
          "SYNTHETIC_HEADER_SECRET",
          "SYNTHETIC_FILE_SECRET",
        ],
        screenshots: true,
        textAttachments: true,
        textBodies: true,
        externalArtifacts: true,
      },
    }),
  ];
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: { ...process.env, API_URL: url, GLOBAL_FAIL: extra.globalFail ?? "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (b) => (log += b));
  child.stderr.on("data", (b) => (log += b));
  if (extra.interruptMs)
    setTimeout(() => child.kill("SIGTERM"), extra.interruptMs);
  const code = await new Promise((r) => child.on("exit", r));
  await new Promise((r) => server.close(r));
  fs.writeFileSync(path.join(artifacts, "console.txt"), log);
  fs.writeFileSync(
    path.join(artifacts, "execution.json"),
    JSON.stringify(
      {
        command: [process.execPath, ...args],
        exit: code,
        workers: extra.workers ?? 2,
      },
      null,
      2,
    ),
  );
  const created = fs
    .readdirSync(out)
    .filter((n) => n.endsWith(".html") && !previousReports.has(n));
  const report = extra.validation
    ? path.join(out, "report.html")
    : created.length === 1
      ? path.join(out, created[0])
      : undefined;
  return { code, out, artifacts, log, report };
};
if (require.main === module)
  exports
    .run(process.argv[2] ?? "normal", {
      tags: process.argv.includes("--tags")
        ? process.argv[process.argv.indexOf("--tags") + 1]
        : undefined,
    })
    .then((r) => {
      console.log(r.log);
      process.exitCode = r.code ?? 1;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
