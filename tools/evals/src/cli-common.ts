// Command-line options and output shared by the client runners.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { CaseSource } from "./cases.ts";
import { type Summary, toMarkdown, writeSummary } from "./score.ts";

/** Variable name prefixes that can carry a ShapeDiver key into an eval run. */
export const KEY_VARIABLE_PREFIXES = [
  "SHAPEDIVER_",
  // Claude Code passes plugin options to hooks under this prefix, and the plugin's status hook
  // maps them back to SHAPEDIVER_* (review X09).
  "CLAUDE_PLUGIN_OPTION_",
] as const;

/**
 * The environment without any variable that can carry a ShapeDiver key, so no eval run (and
 * no MCP server, hook or helper a run starts) can read one from the developer's shell (M1
 * plan, WP6; review X09). Every runner and helper passes this to every process it starts.
 */
export function withoutShapeDiverVariables(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !KEY_VARIABLE_PREFIXES.some((prefix) => name.toUpperCase().startsWith(prefix))),
  );
}

export interface RunOptions {
  /** Case id filter: glob with `*`, otherwise substring. */
  casePattern?: string;
  limit?: number;
  maxCostUsd: number;
  /** Print the JSON summary instead of Markdown. */
  json: boolean;
  /** Runs per case. */
  runs: number;
  source: CaseSource;
  /** Routing cases file instead of evals/routing/cases.json. */
  casesFile?: string;
  /** Model override for the client. */
  model?: string;
  /** Claude only: agent runs at once (claude plugin eval --concurrency, 1-8). */
  concurrency?: number;
  /** Codex only: model provider instead of a ChatGPT or OpenAI login (see codex-provider.ts). */
  provider?: string;
  keepTemp: boolean;
  /** Claude only: add the no-plugin baseline arm (--ablation with-without). */
  baseline: boolean;
  help: boolean;
}

export const COMMON_USAGE = `Options:
  --case <pattern>        only cases whose id matches (glob with *, otherwise substring)
  --limit <n>             at most n cases (after --case)
  --max-cost-usd <usd>    stop when the run reaches this cost (default 5)
  --runs <n>              runs per case (default 1)
  --source <s>            all | routing | queries (default all)
  --cases <file>          routing cases file (default evals/routing/cases.json)
  --model <model>         model passed to the client
  --concurrency <n>       Claude only: cases run at once, 1-8 (default 1)
  --provider <name>       Codex only: model provider instead of a login (openrouter)
  --json                  print the JSON summary instead of Markdown
  --keep-temp             keep the temporary workspace
  --baseline              Claude only: also run the no-plugin baseline arm
  -h, --help              this help
Results: evals/results/<client>-<date>.json`;

function positiveNumber(name: string, value: string | undefined, fallback: number, integer: boolean): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || (integer && !Number.isInteger(parsed))) {
    throw new Error(`--${name} must be a positive ${integer ? "integer" : "number"}, got ${value}`);
  }
  return parsed;
}

export function parseRunOptions(argv: readonly string[]): RunOptions {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      case: { type: "string" },
      limit: { type: "string" },
      "max-cost-usd": { type: "string" },
      runs: { type: "string" },
      source: { type: "string" },
      cases: { type: "string" },
      model: { type: "string" },
      provider: { type: "string" },
      concurrency: { type: "string" },
      json: { type: "boolean", default: false },
      "keep-temp": { type: "boolean", default: false },
      baseline: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  const source = values.source ?? "all";
  if (source !== "all" && source !== "routing" && source !== "queries") {
    throw new Error(`--source must be all, routing or queries, got ${source}`);
  }
  const options: RunOptions = {
    maxCostUsd: positiveNumber("max-cost-usd", values["max-cost-usd"], 5, false),
    json: values.json,
    runs: positiveNumber("runs", values.runs, 1, true),
    source,
    keepTemp: values["keep-temp"],
    baseline: values.baseline,
    help: values.help,
  };
  if (values.case !== undefined) options.casePattern = values.case;
  if (values.limit !== undefined) options.limit = positiveNumber("limit", values.limit, 0, true);
  if (values.cases !== undefined) options.casesFile = isAbsolute(values.cases) ? values.cases : resolve(values.cases);
  if (values.model !== undefined) options.model = values.model;
  if (values.provider !== undefined) options.provider = values.provider;
  if (values.concurrency !== undefined) {
    const concurrency = positiveNumber("concurrency", values.concurrency, 1, true);
    if (concurrency > 8) throw new Error(`--concurrency must be 1-8, got ${values.concurrency}`);
    options.concurrency = concurrency;
  }
  return options;
}

/** Prints the summary (Markdown or JSON) and writes the results file. Returns the exit code. */
export function finish(root: string, summary: Summary, json: boolean): number {
  const file = writeSummary(root, summary);
  if (json) process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  else process.stdout.write(`${toMarkdown(summary)}\nResults: ${file}\n`);
  if (summary.partial) return 2;
  return summary.pass ? 0 : 1;
}

export function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), `${prefix}-`));
}

export function removeTempDir(dir: string, keep: boolean): void {
  if (keep) {
    console.error(`kept temporary workspace: ${dir}`);
    return;
  }
  rmSync(dir, { recursive: true, force: true });
}

/** Runs `main` as a CLI entry point: usage errors exit 2. */
export async function runCli(main: (argv: readonly string[]) => Promise<number>): Promise<void> {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
