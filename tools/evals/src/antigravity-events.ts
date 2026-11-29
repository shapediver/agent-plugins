// Reading the `agy --print --output-format stream-json` event stream (Antigravity CLI 1.5.17).
//
// stdout is JSON Lines; non-JSON lines are skipped. Events seen:
//   {"event":"init","conversation_id":...,"init":{"cwd","tools":[...]}}
//   {"event":"step_update","step_update":{"step_index","state":"ACTIVE"|"DONE",
//     "step_type":"user_input"|"agent_response"|"tool","tool_name",
//     "tool_info":{"name","parameters":{...}},"text_delta","usage"}}
//   {"event":"result","result":{"status":"SUCCESS"|...,"response","num_turns",
//     "usage":{"input_tokens","output_tokens","thinking_tokens","cache_read_tokens","total_tokens"}}}
//
// How skill loading shows: Antigravity lists installed skills in the model's
// context and the model loads one by reading its SKILL.md with the read_file
// tool, e.g. read_file {"Path": "~/.gemini/config/plugins/shapediver/skills/
// shapediver-viewer/SKILL.md"}. A skill counts as used only when a tool step
// that reads a file reaches state DONE with a path naming `skills/<skill>/SKILL.md`.
// Observed on 2026-11-28 with agy 1.5.17; the run is kept as
// test/fixtures/agy-1.5.17-routing-viewer.jsonl (home folder replaced).

import { skillsIn } from "./codex-events.ts";

export interface AntigravityUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AntigravityRun {
  /** Plugin skills whose SKILL.md was read, in first-seen order. */
  used: string[];
  usage: AntigravityUsage;
  /** Final error when the run did not succeed (authentication, timeout, ...). */
  error?: string;
  completed: boolean;
}

/** Tools that print a file's content to the model. */
const READ_TOOLS = /^(read_file|view_file|read_many_files|open_file)$/i;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** The text of the paths a finished read step names; undefined for any other step. */
export function finishedReadPaths(step: Record<string, unknown>): string | undefined {
  if (step.step_type !== "tool" || step.state !== "DONE") return undefined;
  const info = asRecord(step.tool_info);
  const name = typeof step.tool_name === "string" ? step.tool_name : info?.name;
  if (typeof name !== "string" || !READ_TOOLS.test(name)) return undefined;
  return JSON.stringify(info?.parameters ?? {});
}

export function parseAntigravityEvents(stdout: string, known: readonly string[]): AntigravityRun {
  const run: AntigravityRun = { used: [], usage: { inputTokens: 0, outputTokens: 0 }, completed: false };
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    let event: Record<string, unknown> | undefined;
    try {
      event = asRecord(JSON.parse(trimmed));
    } catch {
      continue;
    }
    if (event === undefined) continue;
    if (event.event === "step_update") {
      const step = asRecord(event.step_update);
      const paths = step === undefined ? undefined : finishedReadPaths(step);
      if (paths === undefined) continue;
      for (const skill of skillsIn(paths, known)) if (!run.used.includes(skill)) run.used.push(skill);
    } else if (event.event === "result") {
      const result = asRecord(event.result) ?? {};
      const usage = asRecord(result.usage);
      if (usage !== undefined) {
        run.usage.inputTokens += typeof usage.input_tokens === "number" ? usage.input_tokens : 0;
        run.usage.outputTokens += (typeof usage.output_tokens === "number" ? usage.output_tokens : 0) + (typeof usage.thinking_tokens === "number" ? usage.thinking_tokens : 0);
      }
      if (result.status === "SUCCESS") run.completed = true;
      else run.error = typeof result.error === "string" ? result.error : `run ended with status ${String(result.status ?? "unknown")}`;
    } else if (event.event === "error" || typeof event.error === "string") {
      const message = typeof event.error === "string" ? event.error : asRecord(event.error)?.message;
      run.error = typeof message === "string" ? message : "error event";
    }
  }
  if (!run.completed && run.error === undefined) run.error = "no result event";
  return run;
}
