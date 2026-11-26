// Behaviour of plugins/shapediver/client-hooks/claude/status.mjs, run the way
// Claude Code runs it (exec form: node <script>), against a temporary plugin copy.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { REPO_ROOT } from "../src/paths.ts";
import { writeFile } from "./fixtures.ts";

const HOOK = "plugins/shapediver/client-hooks/claude/status.mjs";

function pluginCopy(server?: string): string {
  const root = mkdtempSync(join(tmpdir(), "sd-hook-"));
  mkdirSync(join(root, "client-hooks/claude"), { recursive: true });
  copyFileSync(join(REPO_ROOT, HOOK), join(root, "client-hooks/claude/status.mjs"));
  if (server !== undefined) writeFile(root, "server/index.mjs", server);
  return root;
}

function runHook(root: string, env: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, [join(root, "client-hooks/claude/status.mjs")], {
    env: { PATH: process.env.PATH ?? "", ...env },
    encoding: "utf8",
    timeout: 20_000,
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

test("prints nothing and exits 0 when the server is not built", () => {
  assert.deepEqual(runHook(pluginCopy()), { status: 0, stdout: "", stderr: "" });
});

test("prints the server's status output", () => {
  const root = pluginCopy('console.log(`ShapeDiver: ${process.argv[2]}`);\n');
  assert.deepEqual(runHook(root), { status: 0, stdout: "ShapeDiver: status\n", stderr: "" });
});

test("maps Claude's plugin options to the server variables and drops the option variables", () => {
  const root = pluginCopy(
    [
      "const e = process.env;",
      "console.log([e.SHAPEDIVER_ACCESS_KEY_ID, e.SHAPEDIVER_PLATFORM_URL, e.SHAPEDIVER_ACCESS_KEY_SECRET === undefined ? 'no-secret' : 'secret-set',",
      "  Object.keys(e).some((k) => k.startsWith('CLAUDE_PLUGIN_OPTION_')) ? 'options-leaked' : 'options-dropped'].join(' '));",
      "",
    ].join("\n"),
  );
  const out = runHook(root, {
    CLAUDE_PLUGIN_OPTION_ACCESS_KEY_ID: "key-id",
    CLAUDE_PLUGIN_OPTION_PLATFORM_URL: "https://app.shapediver.com",
    CLAUDE_PLUGIN_OPTION_ACCESS_KEY_SECRET: "",
  });
  assert.deepEqual(out, { status: 0, stdout: "key-id https://app.shapediver.com no-secret options-dropped\n", stderr: "" });
});

test("stays silent and exits 0 when the server fails", () => {
  const root = pluginCopy("console.error('boom'); process.exit(3);\n");
  assert.deepEqual(runHook(root), { status: 0, stdout: "", stderr: "" });
});
