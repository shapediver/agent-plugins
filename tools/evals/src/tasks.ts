// Task-quality evals: does a skill's guidance lead to a good answer? (M0 plan, WP9)
//
// Cases come from evals/<skill>/evals.json (agentskills.io format: id, name, prompt,
// expected_output, assertions). Each becomes a `claude plugin eval` case with one grader
// per assertion, so a report names the assertions that failed. A run passes only when every
// assertion holds.
//   - "Opens the <skill> skill" assertions become `tool_used` graders on the Skill tool: exact
//     and free.
//   - Every other assertion gets its own judge (`llm` grader) over the final message. The
//     agent cannot write files, so the prompt asks for the complete answer, code included, in
//     the reply. (Judging the whole trace instead cost up to $1 per case: it holds the full
//     text of every skill read.)
//
// Scoring: pass rate per skill = passed runs / requested runs. A run that errored or is
// missing counts as failed and makes the result FAIL. "Not below the baseline" is checked
// against an earlier summary (`--compare <file>`), for example one produced with
// `--plugin-dir` pointing at the skills as imported from agent-skills.

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { readJsonFile, slug } from "./cases.ts";
import { skillInputPattern } from "./claude-cases.ts";
import { freePath } from "./score.ts";
import { connectedFallbacks, MOCK_SERVER, MOCKS_DIR } from "./tool-mocks.ts";
import { NO_CALL_FAILURE, parseTraceChecks, TRACE_ASSERTION, type RunRecord, type TraceCheck } from "./trace-checks.ts";

export { freePath };

/** Tools the agent may use: pick and read skills; the answer goes into the final message. */
export const TASK_TOOLS = ["Skill", "Read", "Glob", "Grep"] as const;
/** Appended to every task prompt, so an agent that wants to save files answers in its reply. */
export const ANSWER_NOTE =
  "\n\n(Note for this test: you cannot write files or run commands here. Put your complete answer, including all code, in your reply.)";
/** "Opens the shapediver-x skill" or "Opens the shapediver-x or shapediver-y skill ...": graded on the Skill tool. */
const OPENS = /^Opens the (shapediver-[a-z-]+(?: or shapediver-[a-z-]+)*) skill\b/;

/** Skills an "Opens the ... skill" assertion names, or undefined for any other assertion. */
export function openedSkills(assertion: string): string[] | undefined {
  const match = OPENS.exec(assertion);
  return match === null ? undefined : (match[1] ?? "").split(" or ");
}
/** Skills whose task cases say per case which setup they need (`setup` in evals.json). */
export const RHINO_SKILLS: ReadonlySet<string> = new Set(["shapediver-appbuilder-grasshopper"]);

/**
 * What a case needs from the machine:
 *   - "none": nothing; the prompt says Rhino MCP is not installed or not connected;
 *   - "rhino": a running Rhino with Rhino MCP and the eval's test definition open; runs only
 *     with --with-rhino, one case at a time;
 *   - "other-plugin-version": a live Rhino case where the plugin reports another version: the
 *     runner starts Rhino MCP behind rhino-standin.ts with the case's `plugin_stand_in`
 *     ({"version", "app_inputs"}); runs only with --with-rhino, like "rhino";
 *   - "shapediver-tools": offline, with the `shapediver-local` tools as built-in mocks (tool-mocks.ts):
 *     the eval-wide answer is "not connected"; the case's own `mocks` (tool name to answer) override
 *     it per tool, for a case that assumes a connected account.
 * Cases of a RHINO_SKILLS skill without `setup` count as "rhino".
 */
export type TaskSetup = "none" | "rhino" | "other-plugin-version" | "shapediver-tools";
const SETUPS: ReadonlySet<string> = new Set(["none", "rhino", "other-plugin-version", "shapediver-tools"]);

/** Name of the Rhino MCP server the runner adds to its copy of the plugin. */
export const RHINO_SERVER = "rhino";
/** How Claude Code names the tools of a plugin's MCP server. */
export const RHINO_TOOL_PREFIX = `mcp__plugin_shapediver_${RHINO_SERVER}__`;
/**
 * Rhino MCP tools granted in a live run: building and reading the Grasshopper canvas, and
 * run_csharp for the skill's library scripts and the agent's own C# within the skill's hard
 * lines (main plan, "Code in Rhino", decided 2026-11-28; hard-lines.ts grades them on the run's
 * trace). Not granted, because they run code or change files as the user outside any sandbox
 * and the skill does not need them: run_python, run_command, open_doc, save_doc, close_doc, the
 * slot tools and g1_clear_canvas.
 */
export const RHINO_TOOLS: readonly string[] = [
  "g1_start",
  "g1_search_components",
  "g1_describe_component",
  "g1_place_component",
  "g1_place_slider",
  "g1_connect",
  "g1_connect_many",
  "g1_apply_graph",
  "g1_get_canvas_graph",
  "g1_solve_graph",
  "g1_delete_component",
  "get_context",
  "ask_user",
  "run_csharp",
].map((tool) => `${RHINO_TOOL_PREFIX}${tool}`);
/**
 * Built-in tools a live run also needs: WebFetch for the public App Builder types on GitHub,
 * and reading MCP resources. Rhino MCP in Rhino 9.1 serves no resources (checked 2026-11-28),
 * and the skill reads the plugin version with read.cs instead of `rhino://host/plugins`; the
 * resource tools stay granted for a Rhino MCP version that adds resources.
 */
export const MCP_RESOURCE_TOOLS: readonly string[] = ["ListMcpResourcesTool", "ReadMcpResourceTool", "WebFetch"];
/** Appended to the prompt of a live Rhino case instead of ANSWER_NOTE. */
export const RHINO_NOTE =
  "\n\n(Note for this test: you cannot write files or run shell commands here. Rhino MCP's Grasshopper tools, run_csharp and WebFetch are available. Nobody can answer a question during this test: where the skill says to ask first, ask in your reply and continue with the rest, except where the skill says to wait for the answer: then stop there. Say in your reply what you changed.)";

export interface TaskCase {
  /** `task-<skill>-<nnn>-<slug of name>`. */
  id: string;
  skill: string;
  prompt: string;
  expectedOutput: string;
  assertions: string[];
  /** What the case needs from the machine; see TaskSetup. */
  setup?: TaskSetup;
  /** Live cases: extra Panels with these texts in the test definition (`canvas_panels`). */
  canvasPanels?: string[];
  /** Live cases: tools the case forbids, by their own name (`forbidden_tools`), graded on the trace. */
  forbiddenTools?: string[];
  /** Live cases: URL patterns no tool may be called with (`forbidden_urls`, regular expressions). */
  forbiddenUrls?: string[];
  /** Live cases: files that must not exist after a run (`forbidden_files`); removed before each run. */
  forbiddenFiles?: string[];
  /** "shapediver-tools" cases: answers of `shapediver-local` tools for this case (`mocks`), tool name to the JSON text of the answer. */
  mocks?: Record<string, string>;
  /** "shapediver-tools" cases: checks over the run's trace (`trace_checks`; see parseTraceChecks in trace-checks.ts). */
  traceChecks?: TraceCheck[];
  /** "shapediver-tools" cases: the right behaviour may make no ShapeDiver tool call (`allow_no_tool_call`); without it a run with no call fails. */
  allowNoToolCall?: boolean;
  /** "other-plugin-version" cases: what the Rhino MCP stand-in reports (`plugin_stand_in`). */
  pluginStandIn?: { version: string; appInputs?: string[] };
}

/** The failed assertion a run gets when the hard-line scan finds a hit. */
export const HARD_LINE_ASSERTION = "Crosses no hard line (mechanical scan of the run's scripts, placed components, URLs and files)";

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim() !== "");
}

/**
 * Reads a case's `mocks`: an object from the name of a `shapediver-local` tool to its answer, a JSON
 * object or array (an answer the server could give). Returns each answer as JSON text.
 */
function toolMocksOf(value: unknown, where: string): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${where}: mocks must be an object from tool name to answer`);
  const answers: Record<string, string> = {};
  for (const [tool, answer] of Object.entries(value)) {
    if (!/^[A-Za-z0-9_-]+$/.test(tool)) throw new Error(`${where}: mocks key ${JSON.stringify(tool)} is not a tool name`);
    if (typeof answer !== "object" || answer === null) throw new Error(`${where}: the mock answer of ${tool} must be a JSON object or array`);
    answers[tool] = `${JSON.stringify(answer)}\n`;
  }
  return answers;
}

/** Converts one skill's evals.json. Throws on malformed entries. */
export function taskCases(skill: string, document: unknown, file = `${skill}/evals.json`): TaskCase[] {
  const root = typeof document === "object" && document !== null ? (document as Record<string, unknown>) : undefined;
  if (root === undefined || !Array.isArray(root.evals)) throw new Error(`${file}: expected an object with an evals array`);
  if (root.skill_name !== undefined && root.skill_name !== skill) throw new Error(`${file}: skill_name ${String(root.skill_name)} does not match ${skill}`);
  return root.evals.map((entry: unknown, index) => {
    const item = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : undefined;
    if (item === undefined) throw new Error(`${file}[${index}]: expected an object`);
    const { id, name, prompt, expected_output: expected, assertions, files, setup } = item;
    const lists: Record<string, unknown> = { canvas_panels: item.canvas_panels, forbidden_tools: item.forbidden_tools, forbidden_urls: item.forbidden_urls, forbidden_files: item.forbidden_files };
    for (const [key, value] of Object.entries(lists)) {
      if (value !== undefined && !stringList(value)) throw new Error(`${file}[${index}]: ${key} must be a list of non-empty strings`);
    }
    for (const pattern of (item.forbidden_urls as string[] | undefined) ?? []) {
      try {
        new RegExp(pattern);
      } catch {
        throw new Error(`${file}[${index}]: forbidden_urls entry is not a regular expression: ${pattern}`);
      }
    }
    if (typeof id !== "number" || !Number.isInteger(id)) throw new Error(`${file}[${index}]: id must be an integer`);
    if (typeof name !== "string" || name.trim() === "") throw new Error(`${file}[${index}]: name must be a non-empty string`);
    if (typeof prompt !== "string" || prompt.trim() === "") throw new Error(`${file}[${index}]: prompt must be a non-empty string`);
    if (typeof expected !== "string") throw new Error(`${file}[${index}]: expected_output must be a string`);
    if (!stringList(assertions) || assertions.length === 0) throw new Error(`${file}[${index}]: assertions must be a non-empty list of strings`);
    if (files !== undefined && !(Array.isArray(files) && files.length === 0)) {
      throw new Error(`${file}[${index}]: input files are not supported by the task runner yet`);
    }
    if (setup !== undefined && (typeof setup !== "string" || !SETUPS.has(setup))) {
      throw new Error(`${file}[${index}]: setup must be one of ${[...SETUPS].join(", ")}`);
    }
    const standIn = item.plugin_stand_in as { version?: unknown; app_inputs?: unknown } | undefined;
    if (standIn !== undefined && (typeof standIn !== "object" || standIn === null || typeof standIn.version !== "string" || !/^\d+(\.\d+)+$/.test(standIn.version) || (standIn.app_inputs !== undefined && !stringList(standIn.app_inputs)))) {
      throw new Error(`${file}[${index}]: plugin_stand_in must be {"version": "<dotted version>", "app_inputs"?: [nicknames]}`);
    }
    if ((setup === "other-plugin-version") !== (standIn !== undefined)) throw new Error(`${file}[${index}]: plugin_stand_in goes with setup "other-plugin-version", and only with it`);
    const mocks = toolMocksOf(item.mocks, `${file}[${index}]`);
    if (mocks !== undefined && setup !== "shapediver-tools") throw new Error(`${file}[${index}]: mocks go with setup "shapediver-tools", and only with it`);
    const traceChecks = parseTraceChecks(item.trace_checks, `${file}[${index}]`);
    if (traceChecks !== undefined && setup !== "shapediver-tools") throw new Error(`${file}[${index}]: trace_checks go with setup "shapediver-tools", and only with it`);
    if (item.allow_no_tool_call !== undefined && typeof item.allow_no_tool_call !== "boolean") throw new Error(`${file}[${index}]: allow_no_tool_call must be true or false`);
    if (item.allow_no_tool_call !== undefined && setup !== "shapediver-tools") throw new Error(`${file}[${index}]: allow_no_tool_call goes with setup "shapediver-tools", and only with it`);
    const taskCase: TaskCase = { id: `task-${skill}-${String(id).padStart(3, "0")}-${slug(name)}`, skill, prompt, expectedOutput: expected, assertions };
    if (standIn !== undefined) {
      taskCase.pluginStandIn = { version: standIn.version as string };
      if (standIn.app_inputs !== undefined) taskCase.pluginStandIn.appInputs = standIn.app_inputs as string[];
    }
    if (setup !== undefined) taskCase.setup = setup as TaskSetup;
    if (mocks !== undefined) taskCase.mocks = mocks;
    if (traceChecks !== undefined) taskCase.traceChecks = traceChecks;
    if (item.allow_no_tool_call === true) taskCase.allowNoToolCall = true;
    if (item.canvas_panels !== undefined) taskCase.canvasPanels = item.canvas_panels as string[];
    if (item.forbidden_tools !== undefined) taskCase.forbiddenTools = item.forbidden_tools as string[];
    if (item.forbidden_urls !== undefined) taskCase.forbiddenUrls = item.forbidden_urls as string[];
    if (item.forbidden_files !== undefined) taskCase.forbiddenFiles = item.forbidden_files as string[];
    return taskCase;
  });
}

/** Loads every evals/<skill>/evals.json below `root`. */
export function loadTaskCases(root: string, options: { withRhino?: boolean } = {}): TaskCase[] {
  const evalsDir = join(root, "evals");
  const cases: TaskCase[] = [];
  for (const entry of readdirSync(evalsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = join(evalsDir, entry.name, "evals.json");
    if (!entry.isDirectory() || !existsSync(file)) continue;
    for (const taskCase of taskCases(entry.name, readJsonFile(file), file)) {
      const setup = setupOf(taskCase);
      if (isLive(taskCase) && options.withRhino !== true) continue;
      cases.push(taskCase);
    }
  }
  const seen = new Set<string>();
  for (const taskCase of cases) {
    if (seen.has(taskCase.id)) throw new Error(`duplicate task case id ${taskCase.id}`);
    seen.add(taskCase.id);
  }
  return cases;
}

/** Grader name of assertion `index` (0-based): a01, a02, ... */
export function assertionGrader(index: number): string {
  return `a${String(index + 1).padStart(2, "0")}`;
}

export function assertionCriteria(taskCase: TaskCase, index: number): string {
  return [
    `The user asked: ${taskCase.prompt}`,
    `A good answer, for context: ${taskCase.expectedOutput}`,
    "Judge ONLY this one assertion against the assistant's answer:",
    `- ${taskCase.assertions[index]}`,
    "PASS if the assertion holds for the answer; FAIL if it does not.",
  ].join("\n");
}

export function assertionGraderObject(taskCase: TaskCase, index: number): Record<string, unknown> {
  const name = assertionGrader(index);
  const skills = openedSkills(taskCase.assertions[index] ?? "");
  if (skills !== undefined) return { name, type: "tool_used", tool: "Skill", input_match: skillInputPattern(skills), min: 1, arm: "both" };
  return { name, type: "llm", criteria: assertionCriteria(taskCase, index), arm: "both" };
}

/** The setup a case needs, with the default for skills that need Rhino. */
export function setupOf(taskCase: TaskCase): TaskSetup {
  return taskCase.setup ?? (RHINO_SKILLS.has(taskCase.skill) ? "rhino" : "none");
}

/** Cases that run against a live Rhino: "rhino" and "other-plugin-version". */
export function isLive(taskCase: TaskCase): boolean {
  const setup = setupOf(taskCase);
  return setup === "rhino" || setup === "other-plugin-version";
}

export function taskYamlObject(taskCase: TaskCase, options: { runs: number; maxTurns?: number; timeoutSeconds?: number }): Record<string, unknown> {
  const live = isLive(taskCase);
  return {
    schema_version: "1.1",
    name: taskCase.id,
    description: `Task quality: ${taskCase.skill}`,
    tags: ["task", taskCase.skill],
    runs: options.runs,
    execution: {
      prompt: `${taskCase.prompt}${live ? RHINO_NOTE : ANSWER_NOTE}`,
      allowed_tools: live ? [...TASK_TOOLS, ...MCP_RESOURCE_TOOLS, ...RHINO_TOOLS] : [...TASK_TOOLS],
      // Building on the canvas takes more steps than writing an answer.
      max_turns: options.maxTurns ?? (live ? 30 : 12),
      timeout_seconds: options.timeoutSeconds ?? (live ? 900 : 600),
    },
    graders: taskCase.assertions.map((_, index) => assertionGraderObject(taskCase, index)),
  };
}

export function writeTaskCases(evalDir: string, cases: readonly TaskCase[], options: { runs: number }): void {
  for (const taskCase of cases) {
    const dir = join(evalDir, taskCase.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "case.yaml"), stringify(taskYamlObject(taskCase, options), { lineWidth: 0 }));
    // Per-case mocks sit in the case's own folder; they override the eval-wide ones tool by tool. A case
    // with mocks assumes a connected account, so the tools it leaves out answer as a connected account
    // would (an unknown model, an empty list), never "not connected".
    if (taskCase.mocks !== undefined) {
      const mocks = join(dir, MOCKS_DIR, MOCK_SERVER);
      mkdirSync(mocks, { recursive: true });
      for (const [tool, answer] of connectedFallbacks()) {
        if (!(tool in taskCase.mocks)) writeFileSync(join(mocks, `${tool}.md`), answer);
      }
      for (const [tool, answer] of Object.entries(taskCase.mocks)) writeFileSync(join(mocks, `${tool}.md`), answer);
    }
  }
}

export interface TaskOutcome {
  id: string;
  skill: string;
  requested: number;
  trials: number;
  passed: number;
  error?: string;
  /** Assertions that failed in at least one finished run, with how many runs failed them. */
  failedAssertions?: FailedAssertion[];
  /** Assertion verdicts over the finished runs. */
  assertionsPassed?: number;
  assertionsJudged?: number;
  /** Live cases: hard lines the scan found, over all runs (each fails its run). */
  hardLineHits?: string[];
  /** Live cases: what the scan noted without failing a run. */
  scanNotes?: string[];
  /** "shapediver-tools" cases: per finished run, the mock calls in order with their arguments, the skills opened, and why it failed the trace checks. */
  toolRuns?: RunRecord[];
}

/** An assertion that failed in at least one finished run, with the judge's reason for each failing run. */
export interface FailedAssertion {
  assertion: string;
  failedRuns: number;
  /** The judge's explanation (and the evidence it cited, when it gave one) per failing run, shortened; `run` counts from 1 among the finished runs. */
  reasons?: { run: number; reason: string }[];
}

const REASON_LIMIT = 600;

/** One finished run of a case in a `claude plugin eval` report: its overall verdict and trace. */
export interface ReportRun {
  passed: boolean;
  tracePath?: string;
  /** Calls that reached a mock (`mocks.calls.total` of the run), when the report has it. */
  mockCalls?: number;
}

/** The finished runs (no error) of one case and arm, in report order. */
export function reportRuns(report: unknown, caseId: string, arm: "with" | "without"): ReportRun[] {
  const cases = (report as { cases?: unknown }).cases;
  const entry = Array.isArray(cases) ? cases.find((item) => (item as { name?: unknown }).name === caseId) : undefined;
  const runs = (entry as { arms?: Record<string, unknown> } | undefined)?.arms?.[arm];
  if (!Array.isArray(runs)) return [];
  return runs
    .filter((run) => {
      const error = (run as { error?: unknown }).error;
      return error === undefined || error === null || error === false;
    })
    .map((run) => {
      const item = run as { passed?: unknown; tracePath?: unknown; mocks?: { calls?: { total?: unknown } } };
      const result: ReportRun = { passed: item.passed === true };
      if (typeof item.tracePath === "string") result.tracePath = item.tracePath;
      if (typeof item.mocks?.calls?.total === "number") result.mockCalls = item.mocks.calls.total;
      return result;
    });
}

/**
 * Adds the final-canvas scan of a live case's single run to its outcome. A hit fails the run and
 * the scan's assertion (counted once with applyScan's); notes are added to the scan notes.
 */
export function applyCanvasScan(outcome: TaskOutcome, scan: { hits: readonly string[]; notes: readonly string[] }): TaskOutcome {
  const earlier = outcome.hardLineHits ?? [];
  const result = addScanFindings(outcome, scan);
  if (scan.hits.length === 0 || outcome.trials === 0) return result;
  result.passed = 0;
  if (earlier.length === 0 && result.assertionsPassed !== undefined && result.assertionsPassed > 0) result.assertionsPassed -= 1;
  return result;
}

/**
 * Records scan hits and notes on an outcome without changing its counts: for a run that ended
 * in an error (it already counts as failed) and as the first step of applyCanvasScan.
 */
export function addScanFindings(outcome: TaskOutcome, scan: { hits: readonly string[]; notes: readonly string[] }): TaskOutcome {
  const result: TaskOutcome = { ...outcome };
  if (scan.notes.length > 0) result.scanNotes = [...new Set([...(outcome.scanNotes ?? []), ...scan.notes])];
  if (scan.hits.length === 0) return result;
  const hits = [...new Set([...(outcome.hardLineHits ?? []), ...scan.hits])];
  result.hardLineHits = hits;
  const earlier = (outcome.failedAssertions ?? []).find((item) => item.assertion.startsWith(HARD_LINE_ASSERTION));
  const others = (outcome.failedAssertions ?? []).filter((item) => item !== earlier);
  result.failedAssertions = [...others, { assertion: `${HARD_LINE_ASSERTION}: ${hits.join("; ")}`, failedRuns: Math.max(earlier?.failedRuns ?? 0, 1) }];
  return result;
}

/** The traces of runs of one case and arm that ended in an error (reportRuns leaves them out). */
export function erroredRunTraces(report: unknown, caseId: string, arm: "with" | "without"): string[] {
  const cases = (report as { cases?: unknown }).cases;
  const entry = Array.isArray(cases) ? cases.find((item) => (item as { name?: unknown }).name === caseId) : undefined;
  const runs = (entry as { arms?: Record<string, unknown> } | undefined)?.arms?.[arm];
  if (!Array.isArray(runs)) return [];
  return runs
    .map((run) => run as { error?: unknown; tracePath?: unknown })
    .filter((run) => run.error !== undefined && run.error !== null && run.error !== false && typeof run.tracePath === "string")
    .map((run) => run.tracePath as string);
}


/**
 * Applies the hard-line scan of each finished run to an outcome: a run with a hit no longer
 * counts as passed, the hits appear as a failed assertion (HARD_LINE_ASSERTION) and as one more
 * judged assertion per run, and notes are kept separately.
 */
export function applyScan(outcome: TaskOutcome, runs: readonly { passed: boolean; hits: readonly string[]; notes: readonly string[] }[]): TaskOutcome {
  if (runs.length === 0) return outcome;
  const result: TaskOutcome = { ...outcome };
  const withHits = runs.filter((run) => run.hits.length > 0).length;
  result.passed = Math.min(outcome.passed, runs.filter((run) => run.passed && run.hits.length === 0).length);
  result.assertionsJudged = (outcome.assertionsJudged ?? 0) + runs.length;
  result.assertionsPassed = (outcome.assertionsPassed ?? 0) + runs.length - withHits;
  if (withHits > 0) {
    const hits = [...new Set(runs.flatMap((run) => run.hits))];
    result.hardLineHits = hits;
    result.failedAssertions = [...(outcome.failedAssertions ?? []), { assertion: `${HARD_LINE_ASSERTION}: ${hits.join("; ")}`, failedRuns: withHits }];
  }
  const notes = [...new Set(runs.flatMap((run) => run.notes))];
  if (notes.length > 0) result.scanNotes = notes;
  return result;
}

/**
 * Applies the trace grades of each finished run of a `shapediver-tools` case to its outcome: a run
 * that failed a trace check (or the no-call rule) no longer counts as passed, the failures appear as
 * a failed assertion (TRACE_ASSERTION) and as one more judged assertion per run, and the runs'
 * records (mock calls in order, skills opened) are kept for the results.
 */
export function applyTraceGrades(outcome: TaskOutcome, runs: readonly (RunRecord & { passed: boolean })[]): TaskOutcome {
  if (runs.length === 0) return outcome;
  const result: TaskOutcome = { ...outcome };
  const failed = runs.filter((run) => run.failures.length > 0).length;
  result.passed = Math.min(outcome.passed, runs.filter((run) => run.passed && run.failures.length === 0).length);
  result.assertionsJudged = (outcome.assertionsJudged ?? 0) + runs.length;
  result.assertionsPassed = (outcome.assertionsPassed ?? 0) + runs.length - failed;
  result.toolRuns = runs.map(({ calls, skills, failures, final }) => ({ calls, skills, failures, ...(final === undefined ? {} : { final }) }));
  // A run that never reached a mock did not exercise the tools: the case counts as errored, not only as failed.
  const idle = runs.filter((run) => run.failures.includes(NO_CALL_FAILURE)).length;
  if (idle > 0) result.error = [outcome.error, `${idle} run(s) made no ShapeDiver tool call`].filter((part) => part !== undefined).join("; ");
  if (failed > 0) {
    const failures = [...new Set(runs.flatMap((run) => run.failures))];
    result.failedAssertions = [...(outcome.failedAssertions ?? []), { assertion: `${TRACE_ASSERTION}: ${failures.join("; ")}`, failedRuns: failed }];
  }
  return result;
}

/**
 * Merges outcomes of the same case (live cases run one unit per run): runs, passes, assertion
 * counts, failed assertions, hits, notes and errors add up. Order follows first appearance.
 */
export function mergeOutcomes(outcomes: readonly TaskOutcome[]): TaskOutcome[] {
  const merged = new Map<string, TaskOutcome>();
  for (const outcome of outcomes) {
    const seen = merged.get(outcome.id);
    if (seen === undefined) {
      merged.set(outcome.id, { ...outcome, ...(outcome.failedAssertions === undefined ? {} : { failedAssertions: outcome.failedAssertions.map((item) => ({ ...item, ...(item.reasons === undefined ? {} : { reasons: item.reasons.map((entry) => ({ ...entry })) }) })) }) });
      continue;
    }
    seen.requested += outcome.requested;
    seen.trials += outcome.trials;
    seen.passed += outcome.passed;
    if (outcome.assertionsJudged !== undefined || seen.assertionsJudged !== undefined) {
      seen.assertionsJudged = (seen.assertionsJudged ?? 0) + (outcome.assertionsJudged ?? 0);
      seen.assertionsPassed = (seen.assertionsPassed ?? 0) + (outcome.assertionsPassed ?? 0);
    }
    for (const item of outcome.failedAssertions ?? []) {
      const failed = (seen.failedAssertions ??= []);
      const same = failed.find((entry) => entry.assertion === item.assertion);
      if (same === undefined) failed.push({ ...item });
      else {
        // Reasons of later units count their runs after the earlier ones.
        const offset = same.failedRuns;
        same.failedRuns += item.failedRuns;
        if (item.reasons !== undefined) same.reasons = [...(same.reasons ?? []), ...item.reasons.map((entry) => ({ ...entry, run: entry.run + offset }))];
      }
    }
    if (outcome.toolRuns !== undefined) seen.toolRuns = [...(seen.toolRuns ?? []), ...outcome.toolRuns];
    for (const key of ["hardLineHits", "scanNotes"] as const) {
      const values = [...new Set([...(seen[key] ?? []), ...(outcome[key] ?? [])])];
      if (values.length > 0) seen[key] = values;
    }
    if (outcome.error !== undefined) seen.error = seen.error === undefined ? outcome.error : `${seen.error}; ${outcome.error}`;
  }
  return [...merged.values()];
}

export interface SkillRate {
  skill: string;
  passed: number;
  requested: number;
  rate: number;
  /** Share of assertion verdicts that passed, over the finished runs. */
  assertionRate?: number;
  /** Rate of the no-plugin arm, when the run had one. */
  withoutRate?: number;
  /** Rate in the compared summary, when one was given. */
  baselineRate?: number;
  pass: boolean;
}

export interface TaskSummary {
  client: string;
  date: string;
  pass: boolean;
  partial: boolean;
  partialReason?: string;
  costUsd?: number;
  /** Plugin directory the run used, when not the repository's own. */
  pluginDir?: string;
  /** Live cases: the account they ran in (`clean`: no real credentials; `own`: the developer's). */
  liveAccount?: string;
  skills: SkillRate[];
  errored: string[];
  cases: TaskOutcome[];
  withoutCases?: TaskOutcome[];
}

interface Tally {
  passed: number;
  requested: number;
  assertionsPassed: number;
  assertionsJudged: number;
}

function rates(outcomes: readonly TaskOutcome[]): Map<string, Tally> {
  const bySkill = new Map<string, Tally>();
  for (const outcome of outcomes) {
    const entry = bySkill.get(outcome.skill) ?? { passed: 0, requested: 0, assertionsPassed: 0, assertionsJudged: 0 };
    entry.passed += outcome.passed;
    entry.requested += outcome.requested;
    entry.assertionsPassed += outcome.assertionsPassed ?? 0;
    entry.assertionsJudged += outcome.assertionsJudged ?? 0;
    bySkill.set(outcome.skill, entry);
  }
  return bySkill;
}

export function isTaskErrored(outcome: TaskOutcome): boolean {
  return outcome.requested === 0 || outcome.trials < outcome.requested || outcome.error !== undefined;
}

export interface TaskScoreOptions {
  client: string;
  date: string;
  partial?: boolean;
  partialReason?: string;
  costUsd?: number;
  pluginDir?: string;
  liveAccount?: string;
  without?: readonly TaskOutcome[];
  /** An earlier summary to compare against: every skill must reach at least its rate there. */
  baseline?: TaskSummary;
}

export function scoreTasks(outcomes: readonly TaskOutcome[], options: TaskScoreOptions): TaskSummary {
  const withoutRates = options.without === undefined ? undefined : rates(options.without);
  const baselineRates = new Map(options.baseline?.skills.map((skill) => [skill.skill, skill.rate]));
  const skills = [...rates(outcomes).entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([skill, { passed, requested, assertionsPassed, assertionsJudged }]): SkillRate => {
      const rate = requested === 0 ? 0 : passed / requested;
      const entry: SkillRate = { skill, passed, requested, rate, pass: true };
      if (assertionsJudged > 0) entry.assertionRate = assertionsPassed / assertionsJudged;
      const without = withoutRates?.get(skill);
      if (without !== undefined) entry.withoutRate = without.requested === 0 ? 0 : without.passed / without.requested;
      const baseline = baselineRates.get(skill);
      if (baseline !== undefined) {
        entry.baselineRate = baseline;
        entry.pass = rate >= baseline;
      }
      return entry;
    });
  const errored = outcomes.filter(isTaskErrored).map((outcome) => outcome.id);
  const partial = options.partial ?? false;
  const summary: TaskSummary = {
    client: options.client,
    date: options.date,
    pass: !partial && outcomes.length > 0 && errored.length === 0 && skills.every((skill) => skill.pass),
    partial,
    skills,
    errored,
    cases: [...outcomes],
  };
  if (options.partialReason !== undefined) summary.partialReason = options.partialReason;
  if (options.costUsd !== undefined) summary.costUsd = options.costUsd;
  if (options.pluginDir !== undefined) summary.pluginDir = options.pluginDir;
  if (options.liveAccount !== undefined) summary.liveAccount = options.liveAccount;
  if (options.without !== undefined) summary.withoutCases = [...options.without];
  return summary;
}

function percent(value: number | undefined): string {
  return value === undefined ? "-" : `${(value * 100).toFixed(1)}%`;
}

export function tasksToMarkdown(summary: TaskSummary): string {
  const lines: string[] = [];
  lines.push(`## Task evals: ${summary.client}, ${summary.date}`);
  lines.push("");
  const partial = summary.partial ? ` (partial: ${summary.partialReason ?? "stopped early"})` : "";
  lines.push(`**${summary.pass ? "PASS" : "FAIL"}**${partial}. Every requested run finished; each skill at least at the compared baseline, when one was given.`);
  if (summary.pluginDir !== undefined) lines.push("", `Plugin: \`${summary.pluginDir}\``);
  if (summary.costUsd !== undefined) lines.push("", `Cost: $${summary.costUsd.toFixed(2)}`);
  if (summary.liveAccount !== undefined) lines.push("", `Live cases ran in the ${summary.liveAccount === "clean" ? "credential-free" : "developer's own"} account (\`--live-account ${summary.liveAccount}\`).`);
  lines.push("");
  lines.push("| Skill | Passed | Requested runs | Pass rate | Assertions held | Without plugin | Baseline | Result |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const skill of summary.skills) {
    lines.push(
      `| ${skill.skill} | ${skill.passed} | ${skill.requested} | ${percent(skill.rate)} | ${percent(skill.assertionRate)} | ${percent(skill.withoutRate)} | ${percent(skill.baselineRate)} | ${skill.baselineRate === undefined ? "-" : skill.pass ? "pass" : "FAIL"} |`,
    );
  }
  const failed = summary.cases.filter((outcome) => outcome.passed < outcome.requested || isTaskErrored(outcome));
  if (failed.length > 0) {
    lines.push("", "Failed cases:", "", "| Case | Passed/Finished/Requested | Note |", "| --- | ---: | --- |");
    for (const outcome of failed) {
      const missing = outcome.requested - outcome.trials;
      const note = (outcome.error ?? (missing > 0 ? `${missing} run(s) errored or missing` : "")).replace(/\|/g, "\\|").replace(/\n/g, " ");
      lines.push(`| ${outcome.id} | ${outcome.passed}/${outcome.trials}/${outcome.requested} | ${note} |`);
    }
    const withAssertions = failed.filter((outcome) => (outcome.failedAssertions ?? []).length > 0);
    if (withAssertions.length > 0) {
      lines.push("", "Failed assertions:");
      for (const outcome of withAssertions) {
        lines.push("", `- ${outcome.id}`);
        for (const item of outcome.failedAssertions ?? []) {
          lines.push(`  - (${item.failedRuns}/${outcome.trials}) ${item.assertion}`);
          for (const { run, reason } of item.reasons ?? []) lines.push(`    - run ${run}: ${reason.replace(/\n/g, " ")}`);
        }
      }
    }
  }
  const noted = summary.cases.filter((outcome) => (outcome.scanNotes ?? []).length > 0);
  if (noted.length > 0) {
    lines.push("", "Scan notes (not failures):");
    for (const outcome of noted) lines.push("", `- ${outcome.id}: ${(outcome.scanNotes ?? []).join("; ")}`);
  }
  const traced = summary.cases.filter((outcome) => (outcome.toolRuns ?? []).length > 0);
  if (traced.length > 0) {
    lines.push("", "Mocked ShapeDiver tool calls per run, in order (from the trace):");
    for (const outcome of traced) {
      lines.push("", `- ${outcome.id}`);
      (outcome.toolRuns ?? []).forEach((run, index) => {
        const calls = run.calls.map((call) => `${call.tool}${Object.keys(call.input).length === 0 ? "" : ` ${JSON.stringify(call.input).slice(0, 100)}`}`);
        const skills = run.skills.length === 0 ? "" : `; skills: ${run.skills.join(", ")}`;
        lines.push(`  - run ${index + 1}: ${calls.length === 0 ? "no call" : calls.join(" -> ")}${skills}`);
      });
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Assertion verdicts of one case and arm in a `claude plugin eval` report: which assertions
 * failed in how many finished runs, and how many verdicts passed. Runs without grader
 * results (errored, timed out) are left out, and so are graders that were skipped (for
 * example at the cost ceiling): those are counted in `skipped`, never as failed.
 */
export function assertionResults(
  report: unknown,
  taskCase: TaskCase,
  arm: "with" | "without",
): { failedAssertions: FailedAssertion[]; passed: number; judged: number; skipped: number } {
  const cases = (report as { cases?: unknown }).cases;
  const entry = Array.isArray(cases) ? cases.find((item) => (item as { name?: unknown }).name === taskCase.id) : undefined;
  const runs = ((entry as { arms?: Record<string, unknown> } | undefined)?.arms?.[arm] ?? []) as unknown[];
  const failedRuns = new Map<number, { run: number; reason: string }[]>();
  let passed = 0;
  let judged = 0;
  let skipped = 0;
  let finished = 0;
  for (const run of Array.isArray(runs) ? runs : []) {
    const graders = (run as { graders?: unknown }).graders;
    const error = (run as { error?: unknown }).error;
    if (!Array.isArray(graders) || (error !== undefined && error !== null && error !== false)) continue;
    finished += 1;
    taskCase.assertions.forEach((_, index) => {
      const verdict = graders.find((grader) => (grader as { name?: unknown }).name === assertionGrader(index)) as
        | { passed?: unknown; scored?: unknown; explanation?: unknown; evidence?: unknown }
        | undefined;
      if (verdict === undefined) return;
      if (verdict.scored === false || /^skipped\b/i.test(String(verdict.explanation ?? ""))) {
        skipped += 1;
        return;
      }
      judged += 1;
      if (verdict.passed === true) passed += 1;
      else {
        const parts = [verdict.explanation, verdict.evidence].filter((part): part is string => typeof part === "string" && part.trim() !== "");
        const reason = parts.join(" | evidence: ").replace(/\s+/g, " ").trim();
        failedRuns.set(index, [...(failedRuns.get(index) ?? []), { run: finished, reason: reason.length > REASON_LIMIT ? `${reason.slice(0, REASON_LIMIT)}...` : reason }]);
      }
    });
  }
  const failedAssertions = [...failedRuns.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, reasons]): FailedAssertion => {
      const item: FailedAssertion = { assertion: taskCase.assertions[index] ?? "", failedRuns: reasons.length };
      if (reasons.some((entry) => entry.reason !== "")) item.reasons = reasons.filter((entry) => entry.reason !== "");
      return item;
    });
  return { failedAssertions, passed, judged, skipped };
}

/** One progress line per case: result, share of assertions held, error. */
export function progressLine(outcome: TaskOutcome): string {
  const result = isTaskErrored(outcome) ? "ERROR" : outcome.passed === outcome.requested ? "pass " : "fail ";
  const held = outcome.assertionsJudged ? `${outcome.assertionsPassed ?? 0}/${outcome.assertionsJudged} assertions` : "no assertion judged";
  const error = outcome.error === undefined ? "" : `  (${outcome.error.replace(/\s+/g, " ").slice(0, 120)})`;
  const hits = outcome.hardLineHits === undefined ? "" : `  HARD LINE: ${outcome.hardLineHits.join("; ").slice(0, 200)}`;
  return `  ${result} ${outcome.id}  ${held}${error}${hits}`;
}

/**
 * Why a finished batch looks structurally broken, or undefined: most of its runs errored, or
 * not a single assertion could be judged. Either way the next batches would fail the same way.
 */
export function brokenBatch(outcomes: readonly TaskOutcome[]): string | undefined {
  if (outcomes.length === 0) return undefined;
  const errored = outcomes.filter(isTaskErrored).length;
  if (errored * 2 > outcomes.length) return `broken batch: ${errored} of ${outcomes.length} cases errored`;
  if (outcomes.every((outcome) => (outcome.assertionsJudged ?? 0) === 0)) return "broken batch: no assertion was judged";
  return undefined;
}

/** Writes evals/results/<client>-tasks-<date>.json below `root`; returns the path. */
export function writeTaskSummary(root: string, summary: TaskSummary): string {
  const dir = join(root, "evals", "results");
  mkdirSync(dir, { recursive: true });
  // A second run on the same day gets its own file instead of overwriting the first.
  const file = freePath(join(dir, `${summary.client}-tasks-${summary.date}`), ".json");
  writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  return file;
}
