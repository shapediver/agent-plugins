// Claude routing evals: `node tools/evals/src/claude.ts [options]` (npm run eval:claude).
//
// `claude plugin eval` reads cases only from an eval dir inside the plugin:
// `--eval-dir` and the manifest's `experimental.evals` take a relative path
// of plain directory names; absolute paths and `..` are rejected. Eval files
// must not ship in the package, so each run assembles a temporary workspace:
// a copy of plugins/shapediver/ with the converted cases in its evals/ folder.
//
// The route of each run is read from its trace (claude's `--keep-temp` keeps `trace.jsonl`; the
// runner removes the run folders again unless its own `--keep-temp` is given): the skills opened and
// the account tools called. An account request also routes correctly when the run called its act
// skill's tools without opening the skill (M1 plan, D25); the `answer` judge must pass either way.
// A run without a trace falls back to the Skill graders.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_DIR, REPO_ROOT } from "../../build/src/paths.ts";
import { filterCases, isCorrect, loadCases, pluginSkills, readJsonFile, type RoutingCase } from "./cases.ts";
import { GRADER_NAME, gradersFor, NO_OTHER_SKILL, parseClaudeReport, type RunDecision, type RunEvidence, writeClaudeCases } from "./claude-cases.ts";
import { COMMON_USAGE, finish, makeTempDir, parseRunOptions, removeTempDir, runCli, withoutShapeDiverVariables } from "./cli-common.ts";
import { type CaseOutcome, type OutcomeFields, outcomeFor, score, today } from "./score.ts";
import { toolName } from "./hard-lines.ts";
import { removeRunFolder, reportTracePaths } from "./run-folders.ts";
import { buildToolMocks, toolSkills, writeToolMocks } from "./tool-mocks.ts";
import { isMockCall, skillsOf, traceEvents } from "./trace-checks.ts";

const CLIENT = "claude";
/** Eval dir inside the workspace plugin copy, relative as `claude plugin eval` requires. */
const EVAL_DIR = "evals";

export async function main(argv: readonly string[]): Promise<number> {
  const options = parseRunOptions(argv);
  if (options.provider !== undefined) throw new Error("--provider is for the Codex runner only");
  if (options.help) {
    console.log(`usage: npm run eval:claude -- [options]\n\n${COMMON_USAGE}`);
    return 0;
  }
  const pluginSource = join(REPO_ROOT, PLUGIN_DIR);
  const known = pluginSkills(pluginSource);
  const loadOptions: Parameters<typeof loadCases>[0] = { root: REPO_ROOT, source: options.source, warn: (message) => console.error(message) };
  if (options.casesFile !== undefined) loadOptions.routingFile = options.casesFile;
  const cases = filterCases(loadCases(loadOptions), options.casePattern, options.limit);
  if (cases.length === 0) {
    console.error("no cases selected");
    return 2;
  }

  // The bundled server's own tools/list answer and its "not connected" answers, so every case sees
  // the account tools as in a fresh install (D19). Asked before anything is created or paid for.
  const toolMocks = await buildToolMocks();
  const toolSkill = toolSkills(toolMocks.tools.tools);
  const actSkills = [...new Set(toolSkill.values())];
  const temp = makeTempDir("shapediver-claude-evals");
  try {
    const plugin = join(temp, "shapediver");
    cpSync(pluginSource, plugin, { recursive: true });
    writeClaudeCases(join(plugin, EVAL_DIR), cases, { knownSkills: known, actSkills, runs: options.runs });
    writeToolMocks(join(plugin, EVAL_DIR), toolMocks);
    const reportFile = join(temp, "report.json");
    const outputDir = join(temp, "output");
    mkdirSync(outputDir);
    const args = [
      "plugin",
      "eval",
      plugin,
      "--eval-dir",
      EVAL_DIR,
      "--ablation",
      options.baseline ? "with-without" : "none",
      "--runs",
      String(options.runs),
      "--max-cost-usd",
      String(options.maxCostUsd),
      "--json",
      reportFile,
      "--output-dir",
      outputDir,
      "--no-publish",
      // The plugin is this repository's own source; the run is non-interactive.
      "--trust-plugin",
      // Keeps each run's trace.jsonl, which decides the route (removed again below).
      "--keep-temp",
    ];
    if (options.model !== undefined) args.push("--model", options.model);
    if (options.concurrency !== undefined) args.push("--concurrency", String(options.concurrency));
    console.error(
      `claude: ${cases.length} case(s), ${options.runs} run(s) each, model ${options.model ?? "account default"}, cost cap $${options.maxCostUsd}`,
    );
    const child = spawnSync("claude", args, { cwd: temp, stdio: ["ignore", "inherit", "inherit"], env: withoutShapeDiverVariables(process.env) });
    if (child.error !== undefined) throw new Error(`could not start claude: ${child.error.message}`);
    if (!existsSync(reportFile)) {
      console.error(`claude plugin eval exited with ${child.status} and wrote no report`);
      return 2;
    }
    const graderNames = new Map(cases.map((routingCase) => [routingCase.id, gradersFor(routingCase, known, actSkills).map((grader) => String(grader.name))]));
    const rawReport = readJsonFile(reportFile);
    const byId = new Map(cases.map((routingCase) => [routingCase.id, routingCase]));
    let report: ReturnType<typeof parseClaudeReport>;
    try {
      report = parseClaudeReport(rawReport, graderNames, "with", (name, run) => decideRun(byId.get(name), run, known, toolSkill));
    } finally {
      // claude's --keep-temp kept every run folder; the runner's own --keep-temp leaves them for the user.
      if (!options.keepTemp) for (const tracePath of reportTracePaths(rawReport)) removeRunFolder(tracePath);
    }
    if (report.partialReason === "auth_failed") console.error("claude: not logged in; start `claude` and run /login, then try again");
    const outcomes: CaseOutcome[] = cases.map((routingCase) => {
      const result = report.cases.get(routingCase.id);
      if (result === undefined) return outcomeFor(routingCase, { requested: options.runs, trials: 0, correct: 0, error: "not run" });
      const fields: OutcomeFields = { requested: options.runs, trials: Math.min(result.trials, options.runs), correct: Math.min(result.correct, options.runs) };
      if (result.used !== undefined) fields.used = result.used;
      if (result.error !== undefined) fields.error = result.error;
      else if (result.trials > options.runs) fields.error = `report has ${result.trials} runs, ${options.runs} requested`;
      return outcomeFor(routingCase, fields);
    });
    // Exit 0/1 are normal (1 also covers cases below threshold); 2 is partial; 130 and 143
    // mean interrupted or terminated; anything else, or a signal, is a broken run.
    const stopped = child.status === null || ![0, 1].includes(child.status);
    const scoreOptions: Parameters<typeof score>[1] = { client: CLIENT, date: today(), partial: report.partial || stopped };
    if (stopped && report.partialReason === undefined) scoreOptions.partialReason = `claude plugin eval exited with ${child.status ?? child.signal}`;
    if (report.partialReason !== undefined) scoreOptions.partialReason = report.partialReason;
    if (report.costUsd !== undefined) scoreOptions.costUsd = report.costUsd;
    return finish(REPO_ROOT, score(outcomes, scoreOptions), options.json);
  } finally {
    removeTempDir(temp, options.keepTemp);
  }
}

/**
 * Decides one run from its trace: the plugin skills it opened and the account tools it called
 * (`tool:<name>` in the results) meet the case's expectation (isCorrect with the D25 tool path), and
 * every judge (`answer`) passed. Undefined, so the Skill graders decide, when the run left no trace.
 */
export function decideRun(routingCase: RoutingCase | undefined, run: RunEvidence, known: readonly string[], toolSkill: ReadonlyMap<string, string>): RunDecision {
  if (routingCase === undefined || run.tracePath === undefined || !existsSync(run.tracePath)) {
    if (routingCase !== undefined) console.error(`  ${routingCase.id}: no trace; the Skill graders decide this run`);
    return undefined;
  }
  const events = traceEvents(readFileSync(run.tracePath, "utf8"));
  const skills = skillsOf(events);
  const calls = events.flatMap((event) => (event.kind === "call" && isMockCall(event.call) ? [toolName(event.call.name)] : []));
  const judges = [...run.graders].filter(([name]) => name !== GRADER_NAME && name !== NO_OTHER_SKILL);
  const correct = judges.every(([, passed]) => passed) && isCorrect(routingCase.expect, skills, known, { calls, toolSkill });
  return { correct, used: [...skills, ...calls.map((call) => `tool:${call}`)] };
}

if (import.meta.main) await runCli(main);
