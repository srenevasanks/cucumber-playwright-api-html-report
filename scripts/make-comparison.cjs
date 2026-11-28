const fs = require("fs"),
  path = require("path");
const base = path.resolve("../..");
const report = (p) => "file:///" + path.join(base, p).replaceAll("\\", "/");
const refs = [
  [
    "JMeter reference",
    "file:///C:/Users/Admin/Downloads/apps/apache-jmeter-5.6.3/bin/a_basics_report_htmlReport_2026_06_20_14_03.html",
  ],
  [
    "Existing Playwright report",
    report("outputs/failure-investigation/report.html"),
  ],
  [
    "Cucumber + Playwright",
    report("work/cucumber-testing/runs/diagnostic/report.html"),
  ],
  [
    "Official Cucumber HTML",
    report("work/cucumber-testing/runs/diagnostic/official.html"),
  ],
];
fs.writeFileSync(
  "../../work/cucumber/comparison.html",
  '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#e5e9f2;font:13px system-ui;color:#0f172a}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:12px}section{min-width:0}h2{font-size:13px;margin:0 0 6px}.surface{height:585px;overflow:hidden;background:white;border:1px solid #cbd5e1;border-radius:6px}iframe{width:1600px;height:1000px;border:0;transform:scale(.585);transform-origin:top left}</style></head><body><div class="grid">' +
    refs
      .map(
        ([name, url], i) =>
          "<section><h2>" +
          name +
          ' · 1600 × 1000 viewport</h2><div class="surface"><iframe id="f' +
          i +
          '" src="' +
          url +
          '"></iframe></div></section>',
      )
      .join("") +
    "</div></body></html>",
);
