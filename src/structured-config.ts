import { parseDocument, isMap } from "yaml";
/** Additive native JSON/YAML profiles; configuration selection stays with Cucumber. */
export function structuredConfiguration(
  text: string,
  extension: string,
): string {
  const yaml = extension !== ".json";
  const document = yaml
    ? parseDocument(text, { prettyErrors: false, uniqueKeys: true })
    : undefined;
  if (document?.errors.length)
    throw Error("Invalid YAML configuration; no files changed");
  const profiles: Record<string, any> = document
    ? document.toJS({ maxAliasCount: 50 })
    : JSON.parse(text);
  if (!profiles || typeof profiles !== "object" || Array.isArray(profiles))
    throw Error("Cucumber configuration must contain named object profiles");
  if (!Object.hasOwn(profiles, "default")) profiles.default = {};
  const output: Record<string, any> = Object.create(null);
  for (const [name, input] of Object.entries(profiles)) {
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw Error(
        "CLI-string profiles require a JavaScript configuration wrapper; no files changed",
      );
    if (document && document.has(name) && !isMap(document.get(name, true)))
      throw Error(
        "Aliased YAML profiles require explicit maps for reversible setup; no files changed",
      );
    const value = structuredClone(input);
    const list = (key: string) => {
      const v = value[key];
      if (v !== undefined && !Array.isArray(v))
        throw Error("Configuration " + key + " must use the native array form");
      return v ?? [];
    };
    const requires = list("require"),
      imports = list("import"),
      formats = list("format");
    if (formats.some((f: unknown) => typeof f !== "string"))
      throw Error("Formatter descriptors must use native string form");
    if (
      formats.some((f: string) =>
        f.includes("cucumber-playwright-api-html-report"),
      )
    )
      throw Error(
        "Existing manual reporter integration detected; no duplicate formatter was added",
      );
    // `require` contains file globs; package specifiers belong in requireModule.
    value.requireModule = [
      "cucumber-playwright-api-html-report/bootstrap",
      ...list("requireModule"),
    ];
    if (!requires.length && !imports.length) {
      if (
        value.paths?.length &&
        !value.paths.every(
          (p: unknown) => typeof p === "string" && p.startsWith("features/"),
        )
      )
        throw Error(
          "Custom default support discovery requires explicit support paths",
        );
      value.import = ["features/**/*.@(js|cjs|mjs)"];
    }
    const sink = ".cucumber-api-report/formatter-structured.tmp";
    value.format = [
      ...formats,
      "cucumber-playwright-api-html-report/cucumber-formatter:" + sink,
    ];
    value.formatOptions = {
      ...value.formatOptions,
      apiReport: {
        ...value.formatOptions?.apiReport,
        automaticCapture: true,
        privateFormatterSink: sink,
        outputDirectory: "reports",
      },
    };
    output[name] = value;
    if (document)
      for (const key of ["requireModule", "import", "format", "formatOptions"])
        if (value[key] !== undefined) document.setIn([name, key], value[key]);
  }
  return document
    ? document.toString()
    : JSON.stringify(output, null, 2) + "\n";
}
