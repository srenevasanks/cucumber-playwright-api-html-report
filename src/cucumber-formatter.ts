import { Formatter } from "@cucumber/cucumber";
import { MessageCollector, type ReportOptions } from "./model.js";
import { renderReport } from "./render.js";
import { executionIdentity, writeExecutionReport } from "./output.js";
import { cleanupAutomaticOptions } from "./auto-options.js";
export default class CucumberApiFormatter extends Formatter {
  constructor(options: any) {
    super(options);
    const settings: ReportOptions =
      options.parsedArgvOptions?.apiReport ??
      options.formatOptions?.apiReport ??
      {};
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
}
