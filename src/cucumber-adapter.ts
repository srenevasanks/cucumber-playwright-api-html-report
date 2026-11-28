import * as original from "@cucumber/cucumber";
export * from "@cucumber/cucumber";
export function setWorldConstructor(Constructor: any): void {
  original.setWorldConstructor(function (options: any) {
    const attach = options.attach;
    const instance: any = Reflect.construct(Constructor, [options]);
    Object.defineProperty(
      instance,
      Symbol.for("cucumber-playwright-api-html-report.world-sink.v1"),
      {
        value: {
          attach,
        },
      },
    );
    return instance;
  });
}
export default { ...original, setWorldConstructor };
