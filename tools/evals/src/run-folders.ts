// The run folders `claude plugin eval --keep-temp` leaves behind (`…/e-XXXX/out/trace.jsonl`).
//
// Both Claude runners keep them only long enough to read each run's trace (skills opened, tool
// calls), then remove them again; the runners' own `--keep-temp` leaves them for the user.

import { chmodSync, existsSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** The trace file (or the leftover folder of a run without one) of every run in a report, every case and arm, errored runs included. */
export function reportTracePaths(report: unknown): string[] {
  const cases = (report as { cases?: unknown }).cases;
  const paths: string[] = [];
  for (const entry of Array.isArray(cases) ? cases : []) {
    for (const runs of Object.values((entry as { arms?: Record<string, unknown> }).arms ?? {})) {
      for (const run of Array.isArray(runs) ? runs : []) {
        const path = (run as { tracePath?: unknown }).tracePath;
        // A run that wrote no trace can still have left its `e-XXXX` folder.
        if (typeof path === "string" && (existsSync(path) || (basename(dirname(dirname(path))).startsWith("e-") && existsSync(dirname(dirname(path)))))) paths.push(path);
      }
    }
  }
  return paths;
}

/**
 * Removes a run's temporary folder (`…/e-XXXX/out/trace.jsonl`), or at least its trace.
 * claude plugin eval leaves the folder read-only and seals the plugin's home in `sealed/`
 * (mode 000), so the folder and `sealed/` are made writable first.
 */
export function removeRunFolder(tracePath: string): void {
  const root = dirname(dirname(tracePath));
  if (basename(root).startsWith("e-")) {
    for (const dir of [root, join(root, "sealed")]) {
      try {
        if (existsSync(dir)) chmodSync(dir, 0o700);
      } catch {
        // Not ours to change; the removal below reports what is left.
      }
    }
  }
  for (const target of basename(root).startsWith("e-") ? [root, tracePath] : [tracePath]) {
    try {
      rmSync(target, { recursive: true, force: true });
      if (!existsSync(target)) return;
    } catch {
      // Try the trace alone next.
    }
  }
  if (existsSync(tracePath)) console.error(`  could not remove ${tracePath}; delete it by hand`);
  else console.error(`  trace removed; ${root} is left (not removable by the runner)`);
}
