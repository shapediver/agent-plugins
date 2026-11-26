// Every validator run by `npm run check`, in order. The release check runs
// separately through `npm run release-check`.

import { checkDrift } from "./drift.ts";
import { checkMcpConfig } from "./mcp-config.ts";
import { checkPackageRules } from "./package-rules.ts";
import { checkSchemas } from "./schema.ts";
import { checkSecrets } from "./secrets.ts";
import { checkSkills } from "./skills-lint.ts";
import type { Check, CheckResult } from "./types.ts";

export const CHECKS: readonly Check[] = [
  (context) => checkSchemas(context),
  checkDrift,
  checkPackageRules,
  checkMcpConfig,
  checkSecrets,
  checkSkills,
];

/** Prints results; returns 0 when every check passed, 1 otherwise. */
export function report(results: readonly CheckResult[]): number {
  let failed = 0;
  for (const check of results) {
    const ok = check.errors.length === 0;
    if (!ok) failed += 1;
    console.log(`${ok ? "ok  " : "FAIL"} ${check.name}${check.notes.length > 0 ? ` (${check.notes.join("; ")})` : ""}`);
    for (const error of check.errors) console.log(`     - ${error.replaceAll("\n", "\n       ")}`);
  }
  console.log(failed === 0 ? `all ${results.length} checks passed` : `${failed} of ${results.length} checks failed`);
  return failed === 0 ? 0 : 1;
}
