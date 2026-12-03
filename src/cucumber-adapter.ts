import * as original from "@cucumber/cucumber";
import { registerWorldSink, bindWorldDefinition } from "./world-scope.js";
export * from "@cucumber/cucumber";
export const HookTarget = ((original as any).HookTarget ??
  (original as any).default?.HookTarget) as typeof original extends {
  HookTarget: infer Value;
}
  ? Value
  : undefined;
export function setWorldConstructor(Constructor: any): void {
  original.setWorldConstructor(function (options: any) {
    const attach = options.attach;
    const instance: any = Reflect.construct(Constructor, [options]);
    registerWorldSink(instance, attach);
    return instance;
  });
}
type Definition = (...args: any[]) => any;
let userWrapper: ((fn: Definition, options: any) => Definition) | undefined;
export function installDefinitionWrapper(): void {
  original.setDefinitionFunctionWrapper((fn: Definition, options: unknown) =>
    bindWorldDefinition(userWrapper ? userWrapper(fn, options) : fn),
  );
}
export const setDefinitionFunctionWrapper: typeof original.setDefinitionFunctionWrapper =
  (wrapper) => {
    userWrapper = wrapper as (fn: Definition, options: any) => Definition;
    installDefinitionWrapper();
  };
export default {
  ...original,
  ...(original as any).default,
  setWorldConstructor,
  setDefinitionFunctionWrapper,
  HookTarget,
};
