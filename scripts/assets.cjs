const fs = require("node:fs");
fs.writeFileSync(
  "dist/report.html",
  fs
    .readFileSync("src/report.html", "utf8")
    .replace("/*VIEW_CSS*/", () => fs.readFileSync("src/view.css", "utf8"))
    .replace(
      "/*VIEW_SCRIPT*/",
      () =>
        fs
          .readFileSync("dist/curl.js", "utf8")
          .replaceAll("export function", "function") +
        "\n" +
        fs.readFileSync("src/view.js", "utf8") +
        "\n" +
        fs.readFileSync("src/forensics-view.js", "utf8"),
    ),
);

for (const [file, source] of [
  ["playwright-adapter", "playwright"],
  ["playwright-core-adapter", "playwright-core"],
  ["playwright-test-adapter", "@playwright/test"],
]) {
  fs.writeFileSync(
    "dist/" + file + ".cjs",
    "const original=require(" +
      JSON.stringify(source) +
      ');const {wrapRequest}=require("./auto-runtime.js");module.exports={...original,request:wrapRequest(original.request)};\n',
  );
}
fs.writeFileSync("dist/bootstrap.cjs", 'require("./auto-bootstrap.js");\n');
fs.writeFileSync(
  "dist/auto-config.cjs",
  'module.exports=require("./auto-config.js");\n',
);
fs.writeFileSync(
  "dist/cucumber-adapter.cjs",
  'const original=require("@cucumber/cucumber");const {setWorldConstructor,setDefinitionFunctionWrapper}=require("./cucumber-adapter.js");module.exports={...original,setWorldConstructor,setDefinitionFunctionWrapper};\n',
);

for (const file of ["formatter", "capture", "model", "render", "output"])
  fs.writeFileSync(
    "dist/" + file + ".cjs",
    'module.exports=require("./' +
      file +
      '.js")' +
      (file === "formatter" ? ".default" : "") +
      ";\n",
  );

fs.writeFileSync(
  "dist/automatic-assertions.cjs",
  'module.exports=require("./automatic-assertions.js");\n',
);

for (const file of [
  "playwright-test-adapter",
  "playwright-bdd-adapter",
  "playwright-reporter",
  "playwright-config",
  "execution-scope",
])
  fs.writeFileSync(
    "dist/" + file + ".cjs",
    'module.exports=require("./' +
      file +
      '.js")' +
      (["playwright-reporter", "playwright-test-adapter"].includes(file)
        ? ".default"
        : "") +
      ";\n",
  );

fs.writeFileSync(
  "dist/cucumber-formatter.cjs",
  'module.exports=require("./cucumber-formatter.js").default;\n',
);
