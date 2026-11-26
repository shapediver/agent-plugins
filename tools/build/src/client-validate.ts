// `npm run validate:clients`: runs each client's own validator on the plugin
// and the marketplace. Claude Code is required; `agy` and `grok` run only when
// installed and are reported as skipped otherwise.

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { PLUGIN_DIR, REPO_ROOT } from "./paths.ts";

interface ClientRun {
  readonly label: string;
  readonly bin: string;
  readonly args: readonly string[];
  readonly cwd: string;
  /** When true, a missing binary fails the run instead of skipping it. */
  readonly required: boolean;
}

export function clientRuns(root: string): ClientRun[] {
  const plugin = join(root, PLUGIN_DIR);
  return [
    { label: "claude: plugin", bin: "claude", args: ["plugin", "validate", "--strict", PLUGIN_DIR], cwd: root, required: true },
    { label: "claude: marketplace", bin: "claude", args: ["plugin", "validate", "--strict", "."], cwd: root, required: true },
    { label: "antigravity: plugin", bin: "agy", args: ["plugin", "validate", "--strict", "--json", "."], cwd: plugin, required: false },
    { label: "grok: plugin", bin: "grok", args: ["plugin", "validate", "."], cwd: plugin, required: false },
  ];
}

function installed(bin: string): boolean {
  const probe = spawnSync(bin, ["--version"], { encoding: "utf8" });
  return probe.error === undefined;
}

export function validateClients(root: string): number {
  let failures = 0;
  for (const run of clientRuns(root)) {
    if (!installed(run.bin)) {
      if (run.required) {
        failures += 1;
        console.log(`FAIL ${run.label}: ${run.bin} is not installed`);
      } else {
        console.log(`skip ${run.label}: skipped, ${run.bin} not installed`);
      }
      continue;
    }
    const proc = spawnSync(run.bin, run.args, { cwd: run.cwd, encoding: "utf8" });
    const ok = proc.status === 0;
    if (!ok) failures += 1;
    console.log(`${ok ? "ok  " : "FAIL"} ${run.label}: ${run.bin} ${run.args.join(" ")}`);
    const output = `${proc.stdout ?? ""}${proc.stderr ?? ""}`.trim();
    if (output !== "") console.log(output.replace(/^/gm, "     "));
  }
  return failures === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = validateClients(REPO_ROOT);
}
