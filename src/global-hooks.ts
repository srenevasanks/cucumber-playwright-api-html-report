import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
/** Native hook modules stay loaded by Playwright's public configuration loader. */
export function globalHookModules(
  value: unknown,
  phase: string,
  configDirectory: string,
): string[] | undefined {
  if (value === undefined) return;
  const values = typeof value === "string" ? [value] : value;
  if (!Array.isArray(values) || values.some((v) => typeof v !== "string"))
    throw Error("Global hook modules must use native string paths");
  const directory = process.env.API_REPORT_HOOK_RUN;
  if (!directory) throw Error("Global capture coordinate missing");
  return values.map((source, index) => {
    const original = path.resolve(configDirectory, source);
    let module = /\.(mjs|mts)$/.test(original);
    if (!/\.(cjs|cts|mjs|mts)$/.test(original))
      for (let dir = path.dirname(original); ; dir = path.dirname(dir)) {
        const pkg = path.join(dir, "package.json");
        if (fs.existsSync(pkg)) {
          module = JSON.parse(fs.readFileSync(pkg, "utf8")).type === "module";
          break;
        }
        if (path.dirname(dir) === dir) break;
      }
    const target = path.join(
      directory,
      phase + "-" + index + (module ? ".mjs" : ".cjs"),
    );
    const capture = new URL("./hook-scope.js", import.meta.url).href;
    const prefix = module
      ? `import {withHookScope} from ${JSON.stringify(capture)};\nimport original from ${JSON.stringify(pathToFileURL(original).href)};\nexport default `
      : `const {withHookScope}=require(${JSON.stringify(fileURLToPath(capture))});\nconst loaded=require(${JSON.stringify(original)});const original=loaded.default??loaded;\nmodule.exports=`;
    const code = `${prefix}async function(config){return withHookScope({...${JSON.stringify({ name: phase + " " + path.basename(original), phase, worker: "coordinator" })},shard:config.shard?String(config.shard.current)+"/"+String(config.shard.total):undefined},async()=>{const result=await original(config);return typeof result==='function'?async(...args)=>withHookScope({...${JSON.stringify({ name: "globalSetup returned teardown " + path.basename(original), phase: "GLOBAL_TEARDOWN", worker: "coordinator" })},shard:config.shard?String(config.shard.current)+"/"+String(config.shard.total):undefined},()=>result(...args)):result});}\n`;
    if (!fs.existsSync(target)) {
      const tmp = target + "." + randomUUID() + ".tmp";
      fs.writeFileSync(tmp, code, { mode: 0o600 });
      fs.renameSync(tmp, target);
    }
    return target;
  });
}
