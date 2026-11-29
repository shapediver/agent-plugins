// Secrets check: secretlint with the recommended preset over every repository
// file git does not ignore (node_modules and ignored files excluded).

import { runSecretLint } from "secretlint";
import { listRepoFiles } from "../files.ts";
import { result } from "./types.ts";
import type { CheckContext, CheckResult } from "./types.ts";

/** The recommended preset is built into secretlint 14; no separate package is needed. */
const SECRETLINT_CONFIG = { rules: [{ id: "@secretlint/secretlint-rule-preset-recommend" }] };

export async function checkSecrets(context: CheckContext): Promise<CheckResult> {
  const out = result("secrets");
  const files = listRepoFiles(context.root);
  if (files.length === 0) {
    out.notes.push("no files to scan");
    return out;
  }
  const { exitStatus, stdout, stderr } = await runSecretLint({
    cliOptions: { cwd: context.root, filePathOrGlobList: files, noGlob: true },
    engineOptions: {
      cwd: context.root,
      formatter: "compact",
      color: false,
      maskSecrets: true,
      configFileJSON: SECRETLINT_CONFIG,
    },
  });
  if (stderr !== null) out.errors.push(`secretlint failed: ${stderr.message}`);
  if (exitStatus !== 0) {
    const report = (stdout ?? "").trim();
    out.errors.push(report === "" ? `secretlint exited with ${exitStatus}` : report);
  }
  out.notes.push(`scanned ${files.length} files`);
  return out;
}
