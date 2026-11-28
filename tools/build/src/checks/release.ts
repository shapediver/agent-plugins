// Release check (`npm run release-check`, not part of `npm run check`):
// fails while tools/build/placeholder-assets.txt lists files, the source manifest has no licence, or the
// Claude Desktop bundle cannot be assembled: the built server, its third-party notices, the
// PNG icon and a fresh .mcpb manifest (M1 plan, WP9). Run `npm run build:server` first.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readJsonObject } from "../json.ts";
import { bundleProblems } from "../mcpb.ts";
import { PLUGIN_DIR, SOURCE_MANIFEST } from "../paths.ts";
import { result } from "./types.ts";
import type { CheckContext, CheckResult } from "./types.ts";

export const PLACEHOLDERS_FILE = "tools/build/placeholder-assets.txt";

/** Non-empty, non-comment lines of the placeholder list. */
export function listedPlaceholders(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

export async function checkRelease(context: CheckContext): Promise<CheckResult> {
  const out = result("release");
  const placeholders = join(context.root, PLACEHOLDERS_FILE);
  if (existsSync(placeholders)) {
    for (const entry of listedPlaceholders(readFileSync(placeholders, "utf8"))) {
      out.errors.push(`${PLUGIN_DIR}/assets/${entry}: placeholder asset (listed in ${PLACEHOLDERS_FILE}); replace it before a release`);
    }
  }
  const source = readJsonObject(join(context.root, SOURCE_MANIFEST));
  if (typeof source.license !== "string" || source.license.trim() === "") {
    out.errors.push(`${SOURCE_MANIFEST}: "license" missing`);
  }
  for (const problem of bundleProblems(context.root)) out.errors.push(`.mcpb: ${problem}`);
  return out;
}
