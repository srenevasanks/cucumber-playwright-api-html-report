import "./cucumber-scope.js";
import { Before, After } from "@cucumber/cucumber";
import { beginScenario, endScenario } from "./auto-runtime.js";
import { readAutomaticOptions } from "./auto-options.js";
import { installDefinitionWrapper } from "./cucumber-adapter.js";
installDefinitionWrapper();
Before(
  { name: "Initialize automatic API evidence" },
  function ({ testCaseStartedId }) {
    beginScenario(this, readAutomaticOptions(), testCaseStartedId);
  },
);
After({ name: "Finalize automatic API evidence" }, function () {
  endScenario(this);
});
