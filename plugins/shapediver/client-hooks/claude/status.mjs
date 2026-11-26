// Claude Code SessionStart hook (Claude delta, section 6). Read-only: runs the
// bundled server's `status` command and prints what it reports, which Claude
// Code adds to the session context. Runs in exec form without a shell, so it
// works the same on Windows, macOS and Linux.
//
// It never fails the session: when the server is not built (development
// checkouts have no server/), when it times out or when it fails, the hook
// prints nothing and exits 0.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../../server/index.mjs", import.meta.url));
const TIMEOUT_MS = 8_000;

// Claude Code passes userConfig values to hooks only as CLAUDE_PLUGIN_OPTION_<KEY>;
// the server reads the SHAPEDIVER_* variables (main plan, Architecture).
const OPTIONS = {
  ACCESS_KEY_ID: "SHAPEDIVER_ACCESS_KEY_ID",
  ACCESS_KEY_SECRET: "SHAPEDIVER_ACCESS_KEY_SECRET",
  PLATFORM_URL: "SHAPEDIVER_PLATFORM_URL",
};

function serverEnv() {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!name.startsWith("CLAUDE_PLUGIN_OPTION_")) env[name] = value;
  }
  for (const [option, variable] of Object.entries(OPTIONS)) {
    const value = process.env[`CLAUDE_PLUGIN_OPTION_${option}`];
    if (value !== undefined && value !== "") env[variable] = value;
  }
  return env;
}

try {
  if (existsSync(SERVER)) {
    const run = spawnSync(process.execPath, [SERVER, "status"], {
      env: serverEnv(),
      encoding: "utf8",
      timeout: TIMEOUT_MS,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    if (run.error === undefined && typeof run.stdout === "string" && run.stdout.trim() !== "") {
      process.stdout.write(run.stdout);
    }
  }
} catch {
  // Status is informational only.
}
process.exitCode = 0;
