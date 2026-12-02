import { Formatter } from "@cucumber/cucumber";
import fs from "node:fs";
import path from "node:path";
import { MessageCollector, type ReportOptions } from "./model.js";
import { renderReport } from "./render.js";
import { executionIdentity, writeExecutionReport } from "./output.js";
import { cleanupAutomaticOptions } from "./auto-options.js";
export default class CucumberApiFormatter extends Formatter {
  private sink?: string;
  constructor(options: any) {
    super(options);
    const rawSettings =
      options.parsedArgvOptions?.apiReport ??
      options.formatOptions?.apiReport ??
      {};
    const {
      privateFormatterSink,
      ...settings
    }: ReportOptions & { privateFormatterSink?: string } = rawSettings;
    this.sink = privateFormatterSink;
    const collector = new MessageCollector(settings);
    options.eventBroadcaster.on("envelope", (event: any) => {
      collector.consume(event);
      if (event.testRunFinished) {
        try {
          const model = collector.finish(),
            identity = executionIdentity(
              settings.effectiveTagExpression ?? null,
              "Public Cucumber formatter lifecycle",
              new Date(model.run.started ?? model.generated),
            );
          model.execution = identity;
          writeExecutionReport(
            settings.outputDirectory ?? "reports",
            identity,
            () => renderReport(model),
            true,
          );
        } finally {
          cleanupAutomaticOptions();
        }
      }
    });
  }
  override async finished(): Promise<void> {
    try {
      await super.finished();
    } finally {
      // A private empty stream keeps the original native stdout reporter intact.
      if (
        this.sink &&
        /^\.cucumber-api-report\/formatter-[\w-]+\.tmp$/.test(this.sink)
      )
        try {
          const directory = path.resolve(".cucumber-api-report"),
            file = path.resolve(this.sink);
          if (
            !fs.lstatSync(directory).isSymbolicLink() &&
            path.dirname(fs.realpathSync(file)) === fs.realpathSync(directory)
          )
            fs.unlinkSync(file);
        } catch {
          /* Best-effort cleanup of an empty temporary stream, never execution evidence. */
        }
    }
  }
}
