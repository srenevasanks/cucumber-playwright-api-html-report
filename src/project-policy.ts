import type { ReportOptions } from "./model.js";
/** Run-scoped evidence applies every configured project's privacy policy. */
export function projectPrivacy(
  options: ReportOptions = {},
  projects: readonly { metadata?: any }[] = [],
): ReportOptions {
  const policies = [
    options,
    ...projects.map((p) => p.metadata?.apiReport ?? {}),
  ];
  const strings = (key: "secretValues" | "sensitiveKeys") => [
    ...new Set(
      policies.flatMap((p) =>
        Array.isArray(p[key])
          ? p[key].filter((v: unknown) => typeof v === "string")
          : [],
      ),
    ),
  ];
  return {
    ...options,
    secretValues: strings("secretValues"),
    sensitiveKeys: strings("sensitiveKeys"),
  };
}
