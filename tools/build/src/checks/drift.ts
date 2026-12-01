// Drift check: regenerates into a temporary folder and compares with the
// committed generated files.

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GENERATED_PATHS, generate, loadInputs, writeOutputs } from "../generate.ts";
import { result } from "./types.ts";
import type { CheckContext, CheckResult } from "./types.ts";

export async function checkDrift(context: CheckContext): Promise<CheckResult> {
  const out = result("drift");
  const temp = mkdtempSync(join(tmpdir(), "shapediver-drift-"));
  try {
    writeOutputs(temp, generate(loadInputs(context.root)));
    for (const path of GENERATED_PATHS) {
      const committed = join(context.root, path);
      if (!existsSync(committed)) {
        out.errors.push(`${path}: missing; run npm run build`);
      } else if (readFileSync(committed, "utf8") !== readFileSync(join(temp, path), "utf8")) {
        out.errors.push(`${path}: differs from a fresh generator run; run npm run build (never edit generated files by hand)`);
      }
    }
  } catch (error) {
    out.errors.push(`generator failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return out;
}
