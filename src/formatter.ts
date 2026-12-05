import type { FormatterPlugin } from "@cucumber/cucumber/api";
import { MessageCollector, type ReportOptions } from "./model.js";
import { executionIdentity, writeExecutionReport } from "./output.js";
import { renderReport } from "./render.js";
import { cleanupAutomaticOptions } from "./auto-options.js";
import { addHookScopes } from "./hook-scope.js";
const formatter: FormatterPlugin<ReportOptions> = {
  type: "formatter",
  optionsKey: "apiReport",
  formatter({ on, options, write, logger }) {
    const collector = new MessageCollector(options ?? {});
    on("message", (e) => collector.consume(e));
    return () => {
      try {
        const model = collector.finish();
        addHookScopes(model, options ?? {});
        if (options.outputDirectory) {
          const identity = executionIdentity(
            options.effectiveTagExpression ?? null,
            options.tagExpressionSource ??
              "unavailable: tag expression not provided",
            new Date(model.run.started ?? model.generated),
          );
          model.execution = identity;
          model.title = options.title ?? "Cucumber + Playwright API Report";
          writeExecutionReport(
            options.outputDirectory,
            identity,
            () => renderReport(model),
            true,
          );
        } else write(renderReport(model));
      } catch {
        logger.warn(
          "Cucumber API report generation failed; original runner outcome is unchanged.",
        );
      } finally {
        try {
          cleanupAutomaticOptions();
        } catch {
          logger.warn(
            "Automatic capture settings cleanup incomplete. Report data and runner outcome are unchanged.",
          );
        }
      }
    };
  },
};
export default formatter;
