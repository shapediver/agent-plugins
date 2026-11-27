// Claude task-quality evals: `node tools/evals/src/claude-tasks.ts [options]` (npm run eval:tasks:claude).
//
// Same workspace approach as claude.ts: a temporary copy of the plugin with the converted
// cases in its evals/ folder, because `claude plugin eval` reads cases only from there.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PLUGIN_DIR, REPO_ROOT } from "../../build/src/paths.ts";
import { readJsonFile } from "./cases.ts";
import { parseClaudeReport } from "./claude-cases.ts";
import { makeTempDir, removeTempDir, runCli } from "./cli-common.ts";
import { today } from "./score.ts";
import {
  assertionGrader,
  assertionResults,
  loadTaskCases,
  type TaskCase,
  type TaskOutcome,
  type TaskSummary,
  scoreTasks,
  tasksToMarkdown,
  writeTaskCases,
  writeTaskSummary,
} from "./tasks.ts";

const CLIENT = "claude";
const EVAL_DIR = "evals";

const USAGE = `usage: npm run eval:tasks:claude -- [options]

Options:
  --case <patterns>       only case ids containing one of these comma-separated patterns
                          (ids: task-<skill>-<nnn>-<name>)
  --limit <n>             at most n cases
  --runs <n>              runs per case (default 1)
  --max-cost-usd <usd>    stop when the run reaches this cost (default 10)
  --baseline              also run every case without the plugin
  --plugin-dir <dir>      evaluate this plugin folder instead of plugins/shapediver
                          (for example the skills as imported from agent-skills)
  --compare <file>        an earlier tasks summary; each skill must reach its pass rate there
  --with-rhino            include Grasshopper cases (needs Rhino with Rhino MCP connected)
  --model <model>         model passed to claude
  --judge-model <model>   model of the judge (claude plugin eval default: haiku)
  --concurrency <n>       cases run at once, 1-8 (default 1); same cost, shorter run
  --json                  print the JSON summary instead of Markdown
  --keep-temp             keep the temporary workspace
  -h, --help              this help
Results: evals/results/claude-tasks-<date>.json`;

function positive(name: string, value: string | undefined, fallback: number, integer: boolean): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || (integer && !Number.isInteger(parsed))) throw new Error(`--${name} must be a positive number, got ${value}`);
  return parsed;
}

function absolute(path: string): string {
  return isAbsolute(path) ? path : resolve(path);
}

function outcomes(
  cases: readonly TaskCase[],
  parsed: ReturnType<typeof parseClaudeReport>,
  runs: number,
  report: unknown,
  arm: "with" | "without",
): TaskOutcome[] {
  return cases.map((taskCase) => {
    const result = parsed.cases.get(taskCase.id);
    const outcome: TaskOutcome = { id: taskCase.id, skill: taskCase.skill, requested: runs, trials: 0, passed: 0 };
    if (result === undefined) return { ...outcome, error: "not run" };
    outcome.trials = Math.min(result.trials, runs);
    outcome.passed = Math.min(result.correct, runs);
    const verdicts = assertionResults(report, taskCase, arm);
    if (verdicts.failedAssertions.length > 0) outcome.failedAssertions = verdicts.failedAssertions;
    outcome.assertionsPassed = verdicts.passed;
    outcome.assertionsJudged = verdicts.judged;
    if (verdicts.skipped > 0 && outcome.error === undefined) outcome.error = `${verdicts.skipped} assertion(s) not judged (skipped, for example at the cost ceiling)`;
    if (result.error !== undefined) outcome.error = result.error;
    else if (result.trials > runs) outcome.error = `report has ${result.trials} runs, ${runs} requested`;
    return outcome;
  });
}

export async function main(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      case: { type: "string" },
      limit: { type: "string" },
      runs: { type: "string" },
      "max-cost-usd": { type: "string" },
      baseline: { type: "boolean", default: false },
      "plugin-dir": { type: "string" },
      compare: { type: "string" },
      "with-rhino": { type: "boolean", default: false },
      model: { type: "string" },
      "judge-model": { type: "string" },
      concurrency: { type: "string" },
      json: { type: "boolean", default: false },
      "keep-temp": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const runs = positive("runs", values.runs, 1, true);
  const maxCost = positive("max-cost-usd", values["max-cost-usd"], 10, false);
  const concurrency = values.concurrency === undefined ? undefined : positive("concurrency", values.concurrency, 1, true);
  if (concurrency !== undefined && concurrency > 8) throw new Error(`--concurrency must be 1-8, got ${values.concurrency}`);
  const pluginSource = values["plugin-dir"] === undefined ? join(REPO_ROOT, PLUGIN_DIR) : absolute(values["plugin-dir"]);
  if (!existsSync(join(pluginSource, "skills"))) throw new Error(`no skills/ folder in ${pluginSource}`);
  const compared = values.compare === undefined ? undefined : (readJsonFile(absolute(values.compare)) as TaskSummary);
  let cases = loadTaskCases(REPO_ROOT, { withRhino: values["with-rhino"] });
  if (values.case !== undefined) {
    const patterns = values.case.split(",").map((pattern) => pattern.trim()).filter((pattern) => pattern !== "");
    cases = cases.filter((taskCase) => patterns.some((pattern) => taskCase.id.includes(pattern)));
  }
  if (values.limit !== undefined) cases = cases.slice(0, positive("limit", values.limit, 0, true));
  if (cases.length === 0) {
    console.error("no task cases selected");
    return 2;
  }

  const temp = makeTempDir("shapediver-claude-tasks");
  try {
    const plugin = join(temp, "shapediver");
    cpSync(pluginSource, plugin, { recursive: true });
    writeTaskCases(join(plugin, EVAL_DIR), cases, { runs });
    const reportFile = join(temp, "report.json");
    const outputDir = join(temp, "output");
    mkdirSync(outputDir);
    const args = ["plugin", "eval", plugin, "--eval-dir", EVAL_DIR, "--ablation", values.baseline ? "with-without" : "none"];
    args.push("--runs", String(runs), "--max-cost-usd", String(maxCost), "--json", reportFile, "--output-dir", outputDir, "--no-publish", "--trust-plugin");
    if (values.model !== undefined) args.push("--model", values.model);
    if (values["judge-model"] !== undefined) args.push("--judge-model", values["judge-model"]);
    if (concurrency !== undefined) args.push("--concurrency", String(concurrency));
    console.error(
      `claude: ${cases.length} task case(s), ${runs} run(s) each, model ${values.model ?? "account default"}, ` +
        `judge ${values["judge-model"] ?? "haiku"}, cost cap $${maxCost}`,
    );
    const child = spawnSync("claude", args, { cwd: temp, stdio: ["ignore", "inherit", "inherit"] });
    if (child.error !== undefined) throw new Error(`could not start claude: ${child.error.message}`);
    if (!existsSync(reportFile)) {
      console.error(`claude plugin eval exited with ${child.status} and wrote no report`);
      return 2;
    }
    const report = readJsonFile(reportFile);
    const names = new Map(cases.map((taskCase) => [taskCase.id, taskCase.assertions.map((_, index) => assertionGrader(index))]));
    const withArm = parseClaudeReport(report, names, "with");
    const stopped = child.status === null || ![0, 1].includes(child.status);
    const options: Parameters<typeof scoreTasks>[1] = { client: CLIENT, date: today(), partial: withArm.partial || stopped };
    if (withArm.partialReason !== undefined) options.partialReason = withArm.partialReason;
    else if (stopped) options.partialReason = `claude plugin eval exited with ${child.status ?? child.signal}`;
    if (withArm.costUsd !== undefined) options.costUsd = withArm.costUsd;
    if (values["plugin-dir"] !== undefined) options.pluginDir = pluginSource;
    if (values.baseline) options.without = outcomes(cases, parseClaudeReport(report, names, "without"), runs, report, "without");
    if (compared !== undefined) options.baseline = compared;
    const summary = scoreTasks(outcomes(cases, withArm, runs, report, "with"), options);
    const file = writeTaskSummary(REPO_ROOT, summary);
    if (values.json) process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    else process.stdout.write(`${tasksToMarkdown(summary)}\nResults: ${file}\n`);
    if (summary.partial) return 2;
    return summary.pass ? 0 : 1;
  } finally {
    removeTempDir(temp, values["keep-temp"]);
  }
}

if (import.meta.main) await runCli(main);
