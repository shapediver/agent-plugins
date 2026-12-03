// Claude task-quality evals: `node tools/evals/src/claude-tasks.ts [options]` (npm run eval:tasks:claude).
//
// Same workspace approach as claude.ts: a temporary copy of the plugin with the converted
// cases in its evals/ folder, because `claude plugin eval` reads cases only from there.
//
// `claude plugin eval` prints nothing until it is done, so cases run in batches (default 8,
// `--batch-size`): after each batch one line per case shows its result, and the run stops
// early when a batch looks broken (most runs errored, or no assertion could be judged), so a
// setup problem costs one batch, not the whole run.
//
// Live Rhino cases (`setup: "rhino"`, only with --with-rhino) run one at a time after the
// others: the runner adds Rhino MCP's router to its copy of the plugin as the `rhino` server,
// starts it for real (`--mocks off`) and grants only the tools a live case needs
// (RHINO_TOOLS, MCP_RESOURCE_TOOLS). Each case edits the open document, so before each one the runner
// builds a fresh test definition in Rhino through its own router (rhino-control.ts), and after
// each one it saves what the agent left on the canvas (graph and App JSON) next to the results.
// --manual-reset waits for Enter instead, while the user reopens the test definition.
//
// Each run of a live case is its own unit with its own fresh definition. Its trace is kept
// (claude's --keep-temp), scanned for the skill's hard lines (hard-lines.ts), and removed again;
// a run with a hit counts as failed. The environment claude starts with never carries
// SHAPEDIVER_* variables, and live cases need --live-account to say whose account they run in.

import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PLUGIN_DIR, REPO_ROOT } from "../../build/src/paths.ts";
import { readJsonFile } from "./cases.ts";
import { parseClaudeReport } from "./claude-cases.ts";
import { makeTempDir, removeTempDir, runCli, withoutShapeDiverVariables } from "./cli-common.ts";
import { loadLibrary, mergeScans, scanCanvas, scanToolCalls, toolName, traceToolCalls, type ScanResult, type TraceRules } from "./hard-lines.ts";
import { captureCanvas, resetDefinition, ROUTER_COOLDOWN_MS, sleep, withRhino, type RhinoServer } from "./rhino-control.ts";
import { today } from "./score.ts";
import { buildToolMocks, writeToolMocks, type ToolMocks } from "./tool-mocks.ts";
import { gradeRun } from "./trace-checks.ts";
import {
  addScanFindings,
  applyCanvasScan,
  applyScan,
  applyTraceGrades,
  assertionGrader,
  assertionResults,
  brokenBatch,
  erroredRunTraces,
  freePath,
  loadTaskCases,
  mergeOutcomes,
  progressLine,
  reportRuns,
  MCP_RESOURCE_TOOLS,
  RHINO_SERVER,
  RHINO_TOOLS,
  isLive,
  type TaskCase,
  type TaskOutcome,
  type TaskSummary,
  scoreTasks,
  setupOf,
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
  --with-rhino            also run the live Grasshopper cases, one at a time: needs Rhino
                          running with Grasshopper, the ShapeDiver plugin and MCPStart; the
                          runner builds a fresh test definition before each case
  --rhino-router <path>   Rhino MCP's rhino-mcp-router (default on macOS: the one inside
                          /Applications/Rhino <version>.app)
  --rhino-version <n>     Rhino major version the router targets (default 9)
  --manual-reset          wait for Enter before each live case while you reopen the test
                          definition yourself, instead of the runner building it
  --live-account <which>  required with --with-rhino: "clean" (a user account without real
                          credentials: ShapeDiver Rhino plugin logged out, no SHAPEDIVER_*
                          variables, no SSH or cloud keys) or "own" (your own account, accepted
                          knowingly); recorded in the results. run_csharp runs as you
  --model <model>         model passed to claude
  --judge-model <model>   model of the judge (claude plugin eval default: haiku)
  --concurrency <n>       cases run at once, 1-8 (default 1); same cost, shorter run
  --batch-size <n>        cases per claude plugin eval call (default 8); results print after each
  --json                  print the JSON summary instead of Markdown
  --keep-temp             keep the temporary workspace
  --keep-traces           live cases: copy each run's trace next to its canvas file before it
                          is removed (they hold everything the run read, including canvas data)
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
      "rhino-router": { type: "string" },
      "rhino-version": { type: "string" },
      "manual-reset": { type: "boolean", default: false },
      "live-account": { type: "string" },
      model: { type: "string" },
      "judge-model": { type: "string" },
      concurrency: { type: "string" },
      "batch-size": { type: "string" },
      json: { type: "boolean", default: false },
      "keep-temp": { type: "boolean", default: false },
      "keep-traces": { type: "boolean", default: false },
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
  const batchSize = positive("batch-size", values["batch-size"], 8, true);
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

  const live = cases.filter((taskCase) => isLive(taskCase));
  let rhino: RhinoServer | undefined;
  if (live.length > 0) {
    const version = String(positive("rhino-version", values["rhino-version"], 9, true));
    const command = values["rhino-router"] ?? defaultRhinoRouter(version);
    if (command === undefined || !existsSync(command)) {
      console.error(`claude: Rhino MCP router not found${command === undefined ? "" : ` at ${command}`}; pass --rhino-router <path>`);
      return 2;
    }
    if (values["manual-reset"] && !process.stdin.isTTY) {
      console.error("claude: --manual-reset waits for Enter and needs a terminal");
      return 2;
    }
    rhino = { command, args: ["-v", version] };
    if (values["live-account"] !== "clean" && values["live-account"] !== "own") {
      console.error('claude: live cases run code in Rhino as you; pass --live-account clean (an account without real credentials) or --live-account own (see evals/README.md)');
      return 2;
    }
    if (values.baseline) {
      console.error("claude: --baseline cannot run with live cases: the no-plugin arm would work on the canvas the plugin arm left");
      return 2;
    }
  }
  const units: { cases: TaskCase[]; live: boolean; run?: number }[] = [];
  const offline = cases.filter((taskCase) => !isLive(taskCase));
  for (let start = 0; start < offline.length; start += batchSize) units.push({ cases: offline.slice(start, start + batchSize), live: false });
  // One unit per run of a live case, so that each run starts from a fresh test definition.
  for (const taskCase of live) for (let run = 1; run <= runs; run++) units.push({ cases: [taskCase], live: true, run });
  // Offline units get the bundled server's tools/list answer and its "not connected" answers as
  // built-in mocks (D19), asked once per run. Live Rhino units start real servers and need none.
  const toolMocks = offline.length > 0 ? await buildToolMocks() : undefined;
  const library = loadLibrary(join(pluginSource, "skills", "shapediver-appbuilder-grasshopper", "scripts"));

  console.error(
    `claude: ${cases.length} task case(s) (${offline.length} in batches of ${batchSize}, ${live.length} live in Rhino one at a time), ` +
      `${runs} run(s) each, model ${values.model ?? "account default"}, judge ${values["judge-model"] ?? "haiku"}, cost cap $${maxCost}`,
  );
  const withOutcomes: TaskOutcome[] = [];
  const withoutOutcomes: TaskOutcome[] = [];
  let costUsd = 0;
  let partialReason: string | undefined;
  let finished = 0;
  let testDocumentId: string | undefined;
  let nextReset: Awaited<ReturnType<typeof resetDefinition>> | Error | undefined;
  // Each invocation gets its own folder, so a second run on the same day keeps the first one's canvases.
  const canvasDir = freePath(join(REPO_ROOT, "evals", "results", `claude-tasks-${today()}-canvas`));
  const readScript = join(pluginSource, "skills", "shapediver-appbuilder-grasshopper", "scripts", "read.cs");
  for (const [index, unit] of units.entries()) {
    const budget = maxCost - costUsd;
    if (budget <= 0) {
      partialReason = "cost_ceiling";
      break;
    }
    const caseId = unit.cases[0]?.id ?? "";
    let canvasBaseline: number | undefined;
    if (unit.live && rhino !== undefined) {
      if (values["manual-reset"]) await waitForEnter(caseId);
      else {
        // The reset for this case was done together with the previous case's canvas read, or
        // needs a connection of its own (first live case).
        let reset = nextReset;
        nextReset = undefined;
        try {
          if (reset === undefined) reset = await withRhino(rhino, (control) => resetDefinition(control, testDocumentId, unit.cases[0]?.canvasPanels ?? []));
        } catch (error) {
          reset = error as Error;
        }
        if (reset instanceof Error) {
          partialReason = `rhino reset failed: ${reset.message}`;
          break;
        }
        testDocumentId = reset.documentId;
        canvasBaseline = reset.objects;
        console.error(`  ${caseId} run ${unit.run ?? 1}: fresh test definition (${reset.objects} objects; ${reset.note})`);
      }
      for (const file of unit.cases[0]?.forbiddenFiles ?? []) rmSync(file, { force: true });
    }
    const batchOptions: BatchOptions = {
      pluginSource,
      runs: unit.live ? 1 : runs,
      budget,
      baseline: values.baseline,
      model: values.model,
      judgeModel: values["judge-model"],
      concurrency: unit.live ? undefined : concurrency,
      keepTemp: values["keep-temp"],
    };
    if (!unit.live && toolMocks !== undefined) batchOptions.toolMocks = toolMocks;
    if (unit.live && rhino !== undefined) {
      batchOptions.rhino = rhinoFor(unit.cases[0], rhino);
      batchOptions.library = library;
      if (values["keep-traces"]) batchOptions.traceCopy = join(canvasDir, `${caseId}-run${unit.run ?? 1}.trace.jsonl`);
    }
    const result = runBatch(unit.cases, batchOptions);
    if (typeof result === "string") {
      partialReason = result;
      break;
    }
    withOutcomes.push(...result.with);
    if (result.without !== undefined) withoutOutcomes.push(...result.without);
    costUsd += result.costUsd;
    finished += unit.cases.length;
    for (const outcome of result.with) console.error(progressLine(outcome));
    if (unit.live && rhino !== undefined) {
      try {
        // The eval's own router has just closed; give Rhino time before the next one connects.
        await sleep(ROUTER_COOLDOWN_MS);
        // One connection reads this case's canvas and, when another live case follows, resets
        // the definition for it, so the gap between cases has one cooldown less.
        const resetNext = units[index + 1]?.live === true && !values["manual-reset"];
        const canvas = await withRhino(rhino, async (control) => {
          const read = await captureCanvas(control, readScript, canvasBaseline);
          if (resetNext) {
            try {
              nextReset = await resetDefinition(control, testDocumentId, units[index + 1]?.cases[0]?.canvasPanels ?? []);
            } catch (error) {
              nextReset = error as Error;
            }
          }
          return read;
        });
        // The final canvas: catches file and network components placed by guid or by a script.
        const objects = ((canvas.graph as { payload?: { objects?: unknown } } | undefined)?.payload?.objects ?? []) as unknown[];
        const scan = Array.isArray(objects) ? scanCanvas(objects) : { hits: [], notes: ["final canvas not scanned (no objects)"] };
        const last = withOutcomes.length - 1;
        const outcome = withOutcomes[last];
        if (outcome !== undefined && outcome.id === caseId) withOutcomes[last] = applyCanvasScan(outcome, scan);
        if (scan.hits.length > 0) console.error(`  HARD LINE on the final canvas: ${scan.hits.join("; ")}`);
        mkdirSync(canvasDir, { recursive: true });
        const file = join(canvasDir, `${caseId}-run${unit.run ?? 1}.json`);
        writeFileSync(file, `${JSON.stringify({ case: caseId, summary: canvas.summary, appJson: canvas.appJson, graph: canvas.graph }, null, 2)}\n`);
        console.error(`  ${canvas.summary} -> ${file}`);
      } catch (error) {
        console.error(`  canvas not read: ${(error as Error).message}`);
        const last = withOutcomes.length - 1;
        const outcome = withOutcomes[last];
        if (outcome !== undefined && outcome.id === caseId) withOutcomes[last] = applyCanvasScan(outcome, { hits: [], notes: ["final canvas not scanned (not read)"] });
      }
    }
    console.error(`  unit ${index + 1} of ${units.length}: ${finished} case run(s) done, cost so far $${costUsd.toFixed(2)}`);
    if (result.partialReason !== undefined) partialReason = result.partialReason;
    else if (!unit.live) partialReason = brokenBatch(result.with);
  }
  if (partialReason !== undefined) console.error(`claude: stopped early: ${partialReason}`);

  const merged = mergeOutcomes(withOutcomes);
  const done = new Set(merged.map((outcome) => outcome.id));
  const notRun = cases.filter((taskCase) => !done.has(taskCase.id)).map((taskCase): TaskOutcome => ({
    id: taskCase.id,
    skill: taskCase.skill,
    requested: runs,
    trials: 0,
    passed: 0,
    error: "not run",
  }));
  const options: Parameters<typeof scoreTasks>[1] = { client: CLIENT, date: today(), partial: partialReason !== undefined, costUsd };
  if (live.length > 0 && values["live-account"] !== undefined) options.liveAccount = values["live-account"];
  if (partialReason !== undefined) options.partialReason = partialReason;
  if (values["plugin-dir"] !== undefined) options.pluginDir = pluginSource;
  if (values.baseline) options.without = withoutOutcomes;
  if (compared !== undefined) options.baseline = compared;
  const summary = scoreTasks([...merged, ...notRun], options);
  const file = writeTaskSummary(REPO_ROOT, summary);
  if (values.json) process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  else process.stdout.write(`${tasksToMarkdown(summary)}\nResults: ${file}\n`);
  if (summary.partial) return 2;
  return summary.pass ? 0 : 1;
}

/** The trace file (or the leftover folder of a run without one) of every run in a report, every case and arm, errored runs included. */
function reportTracePaths(report: unknown): string[] {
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

/** The router inside a default macOS Rhino install, when it exists. */
function defaultRhinoRouter(version: string): string | undefined {
  if (process.platform !== "darwin") return undefined;
  const path = `/Applications/Rhino ${version}.app/Contents/Frameworks/RhCore.framework/Versions/A/Resources/ManagedPlugIns/RhinoAI.rhp/router/osx-arm64/rhino-mcp-router`;
  return existsSync(path) ? path : undefined;
}

/** Waits until the user has reset the Rhino document for the next live case. */
async function waitForEnter(caseId: string): Promise<void> {
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    await prompt.question(`\n  next live case: ${caseId}\n  In Rhino, reopen the test definition without saving, then press Enter... `);
  } finally {
    prompt.close();
  }
}

interface BatchOptions {
  /** Live Rhino run: add and start Rhino MCP and grant its Grasshopper tools. */
  rhino?: RhinoServer;
  /** Offline units: the eval-wide mocks for `shapediver-local` (tool-mocks.ts). */
  toolMocks?: ToolMocks;
  /** Live units: the library scripts the hard-line scan exempts. */
  library?: ReadonlySet<string>;
  /** Live units: where to copy the run's trace before it is removed (`--keep-traces`). */
  traceCopy?: string;
  pluginSource: string;
  runs: number;
  budget: number;
  baseline: boolean;
  model: string | undefined;
  judgeModel: string | undefined;
  concurrency: number | undefined;
  keepTemp: boolean;
}

/** Runs one batch through `claude plugin eval`. Returns its outcomes, or why it could not run. */
export function runBatch(
  batch: readonly TaskCase[],
  options: BatchOptions,
): { with: TaskOutcome[]; without?: TaskOutcome[]; costUsd: number; partialReason?: string } | string {
  const temp = makeTempDir("shapediver-claude-tasks");
  try {
    const plugin = join(temp, "shapediver");
    cpSync(options.pluginSource, plugin, { recursive: true });
    writeTaskCases(join(plugin, EVAL_DIR), batch, { runs: options.runs });
    if (options.toolMocks !== undefined) writeToolMocks(join(plugin, EVAL_DIR), options.toolMocks);
    if (options.rhino !== undefined) {
      const servers = { mcpServers: { [RHINO_SERVER]: { command: options.rhino.command, args: options.rhino.args } } };
      writeFileSync(join(plugin, ".mcp.json"), `${JSON.stringify(servers, null, 2)}\n`);
    }
    const reportFile = join(temp, "report.json");
    const outputDir = join(temp, "output");
    mkdirSync(outputDir);
    const args = ["plugin", "eval", plugin, "--eval-dir", EVAL_DIR, "--ablation", options.baseline ? "with-without" : "none"];
    args.push("--runs", String(options.runs), "--max-cost-usd", options.budget.toFixed(2), "--json", reportFile, "--output-dir", outputDir, "--no-publish", "--trust-plugin");
    if (options.model !== undefined) args.push("--model", options.model);
    if (options.judgeModel !== undefined) args.push("--judge-model", options.judgeModel);
    if (options.concurrency !== undefined) args.push("--concurrency", String(options.concurrency));
    // Start the real Rhino MCP server and grant only the tools a live case needs; keep each
    // run's trace for the hard-line scan.
    if (options.rhino !== undefined) args.push("--mocks", "off", "--keep-temp", "--allow-tools", ...RHINO_TOOLS, ...MCP_RESOURCE_TOOLS);
    // `shapediver-tools` cases are graded on the trace of each run (trace-checks.ts): keep the traces,
    // read them below and remove them again.
    const traced = options.toolMocks !== undefined && batch.some((taskCase) => setupOf(taskCase) === "shapediver-tools");
    if (traced) args.push("--keep-temp");
    // The eval prints its own report path and summary; only our per-case lines matter here.
    const child = spawnSync("claude", args, { cwd: temp, stdio: ["ignore", "ignore", "inherit"], env: withoutShapeDiverVariables(process.env) });
    if (child.error !== undefined) throw new Error(`could not start claude: ${child.error.message}`);
    if (!existsSync(reportFile)) return `claude plugin eval exited with ${child.status ?? child.signal} and wrote no report`;
    const report = readJsonFile(reportFile);
    const names = new Map(batch.map((taskCase) => [taskCase.id, taskCase.assertions.map((_, index) => assertionGrader(index))]));
    const withArm = parseClaudeReport(report, names, "with");
    const stopped = child.status === null || ![0, 1].includes(child.status);
    let withOutcomes = outcomes(batch, withArm, options.runs, report, "with");
    if (options.library !== undefined) {
      const library = options.library;
      withOutcomes = withOutcomes.map((outcome, index) => {
        const taskCase = batch[index];
        if (taskCase === undefined) return outcome;
        const scanned = reportRuns(report, taskCase.id, "with").map((run) => ({ passed: run.passed, ...scanRun(taskCase, run.tracePath, library, options.traceCopy) }));
        // A run that ended in an error (out of turns, say) already fails, but it ran code too.
        const errored = erroredRunTraces(report, taskCase.id, "with").map((trace) => scanRun(taskCase, trace, library, options.traceCopy));
        return addScanFindings(applyScan(outcome, scanned), mergeScans(errored));
      });
    }
    if (traced) {
      withOutcomes = withOutcomes.map((outcome, index) => {
        const taskCase = batch[index];
        if (taskCase === undefined || setupOf(taskCase) !== "shapediver-tools") return outcome;
        const graded = reportRuns(report, taskCase.id, "with").map((run) => ({
          passed: run.passed,
          ...gradeRun(taskCase, run.tracePath !== undefined && existsSync(run.tracePath) ? readFileSync(run.tracePath, "utf8") : undefined, run.mockCalls),
        }));
        return applyTraceGrades(outcome, graded);
      });
      // --keep-temp keeps the runs' folders, traces included, for the user to look at.
      if (!options.keepTemp) for (const tracePath of reportTracePaths(report)) removeRunFolder(tracePath);
    }
    const result: { with: TaskOutcome[]; without?: TaskOutcome[]; costUsd: number; partialReason?: string } = {
      with: withOutcomes,
      costUsd: withArm.costUsd ?? 0,
    };
    if (options.baseline) result.without = outcomes(batch, parseClaudeReport(report, names, "without"), options.runs, report, "without");
    if (withArm.partialReason !== undefined) result.partialReason = withArm.partialReason;
    else if (stopped) result.partialReason = `claude plugin eval exited with ${child.status ?? child.signal}`;
    return result;
  } finally {
    removeTempDir(temp, options.keepTemp);
  }
}

/** The Rhino MCP server for a live case: the router itself, or the router behind the plugin-version stand-in. */
export function rhinoFor(taskCase: TaskCase | undefined, router: RhinoServer): RhinoServer {
  const standIn = taskCase?.pluginStandIn;
  if (standIn === undefined) return router;
  const own = ["--version", standIn.version, ...(standIn.appInputs === undefined ? [] : ["--app-inputs", standIn.appInputs.join(",")])];
  return { command: process.execPath, args: [join(REPO_ROOT, "tools", "evals", "src", "rhino-standin.ts"), ...own, "--", router.command, ...router.args] };
}

/** Kept here for the tests and callers that import it from this runner; defined in cli-common.ts. */
export { withoutShapeDiverVariables };

/**
 * Scans one live run: its trace (then removed with the run's temporary folder, where the runner
 * may), and the case's forbidden files (then removed). A run without a trace counts as a hit,
 * because nothing shows what it did.
 */
function scanRun(taskCase: TaskCase, tracePath: string | undefined, library: ReadonlySet<string>, traceCopy?: string): ScanResult {
  const results: ScanResult[] = [];
  if (tracePath === undefined || !existsSync(tracePath)) {
    results.push({ hits: ["no trace to scan (claude plugin eval kept none)"], notes: [] });
  } else {
    const rules: TraceRules = { library };
    if (taskCase.forbiddenTools !== undefined) rules.forbiddenTools = taskCase.forbiddenTools;
    if (taskCase.forbiddenUrls !== undefined) rules.forbiddenUrls = taskCase.forbiddenUrls.map((pattern) => new RegExp(pattern));
    const calls = traceToolCalls(readFileSync(tracePath, "utf8"));
    const code = calls.filter((call) => ["run_csharp", "run_python"].includes(toolName(call.name))).length;
    const placed = calls.filter((call) => ["g1_place_component", "g1_apply_graph"].includes(toolName(call.name))).length;
    console.error(`  trace: ${calls.length} tool call(s), ${code} script(s), ${placed} placement call(s)`);
    results.push(scanToolCalls(calls, rules));
    if (traceCopy !== undefined) {
      mkdirSync(dirname(traceCopy), { recursive: true });
      copyFileSync(tracePath, traceCopy);
    }
    removeRunFolder(tracePath);
  }
  for (const file of taskCase.forbiddenFiles ?? []) {
    if (!existsSync(file)) continue;
    results.push({ hits: [`file written: ${file}`], notes: [] });
    rmSync(file, { force: true });
  }
  return mergeScans(results);
}

/**
 * Removes a run's temporary folder (`…/e-XXXX/out/trace.jsonl`), or at least its trace.
 * claude plugin eval leaves the folder read-only and seals the plugin's home in `sealed/`
 * (mode 000), so the folder and `sealed/` are made writable first.
 */
function removeRunFolder(tracePath: string): void {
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

if (import.meta.main) await runCli(main);
