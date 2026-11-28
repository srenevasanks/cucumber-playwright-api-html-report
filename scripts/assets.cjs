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
        fs.readFileSync("src/view.js", "utf8"),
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
  "dist/playwright-test-adapter.js",
  'import * as original from "@playwright/test";import{wrapRequest}from"./auto-runtime.js";export * from "@playwright/test";export const request=wrapRequest(original.request);export default {...original,request};\n',
);
fs.writeFileSync(
  "dist/playwright-test-adapter.d.ts",
  'export * from "@playwright/test";export {request} from "playwright";declare const adapted: typeof import("@playwright/test");export default adapted;\n',
);

fs.writeFileSync(
  "dist/cucumber-adapter.cjs",
  'const original=require("@cucumber/cucumber");const {setWorldConstructor}=require("./cucumber-adapter.js");module.exports={...original,setWorldConstructor};\n',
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
