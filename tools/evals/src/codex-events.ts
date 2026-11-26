// Reading the `codex exec --json` event stream (Codex CLI 0.169).
//
// stdout is JSON Lines; Codex also logs plain text (ERROR ...) on the same
// streams, so non-JSON lines are skipped. Events seen:
//   {"type":"thread.started","thread_id":...}
//   {"type":"turn.started"}
//   {"type":"item.started"|"item.updated"|"item.completed","item":{"id","type",...}}
//     item types: agent_message, reasoning, command_execution {command,
//     aggregated_output, exit_code, status}, file_change, mcp_tool_call,
//     web_search, todo_list, error {message}
//   {"type":"turn.completed","usage":{"input_tokens","cached_input_tokens","output_tokens"}}
//   {"type":"turn.failed","error":{"message"}} and {"type":"error","message"}
//
// How skill loading shows: Codex lists installed skills (name, description,
// path to SKILL.md) in the model's context and does not emit a dedicated
// "skill loaded" event. The model loads a skill by reading its SKILL.md with a
// shell command, e.g. `sed -n '1,200p' <CODEX_HOME>/plugins/cache/shapediver/
// shapediver/<version>/skills/shapediver-appbuilder/SKILL.md`, which appears as
// a command_execution item. A skill counts as used when the *command* (not its
// output, which may merely list paths) names `skills/<skill>/SKILL.md`.
// Not yet observed against a logged-in Codex (no login on the machine that
// wrote this); recheck with `--keep-temp` and the saved events when it is.

export interface CodexUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}

export interface CodexRun {
  /** Plugin skills whose SKILL.md was read, in first-seen order. */
  used: string[];
  usage: CodexUsage;
  /** Final error when the turn failed (authentication, network, ...). */
  error?: string;
  completed: boolean;
}

const SKILL_FILE = /skills\/([a-z0-9][a-z0-9-]*)\/SKILL\.md/gi;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** Strings in an item that describe what the agent did (never tool output). */
function actionText(item: Record<string, unknown>): string[] {
  const texts: string[] = [];
  for (const key of ["command", "path", "arguments", "input"]) {
    const value = item[key];
    if (typeof value === "string") texts.push(value);
    else if (Array.isArray(value)) texts.push(...value.filter((part): part is string => typeof part === "string"));
    else if (value !== undefined && value !== null) texts.push(JSON.stringify(value));
  }
  const changes = item.changes;
  if (Array.isArray(changes)) for (const change of changes) texts.push(JSON.stringify(change));
  return texts;
}

/** Skill names (limited to `known`) referenced as `skills/<name>/SKILL.md` in `text`. */
export function skillsIn(text: string, known: readonly string[]): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(SKILL_FILE)) {
    const name = match[1];
    if (name !== undefined && known.includes(name) && !found.includes(name)) found.push(name);
  }
  return found;
}

export function parseCodexEvents(stdout: string, known: readonly string[]): CodexRun {
  const run: CodexRun = { used: [], usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 }, completed: false };
  let lastError: string | undefined;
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
    switch (event.type) {
      case "item.started":
      case "item.updated":
      case "item.completed": {
        const item = asRecord(event.item);
        if (item === undefined) break;
        for (const text of actionText(item)) {
          for (const skill of skillsIn(text, known)) if (!run.used.includes(skill)) run.used.push(skill);
        }
        break;
      }
      case "turn.completed": {
        const usage = asRecord(event.usage);
        run.completed = true;
        if (usage !== undefined) {
          run.usage.inputTokens += typeof usage.input_tokens === "number" ? usage.input_tokens : 0;
          run.usage.cachedInputTokens += typeof usage.cached_input_tokens === "number" ? usage.cached_input_tokens : 0;
          run.usage.outputTokens += typeof usage.output_tokens === "number" ? usage.output_tokens : 0;
        }
        break;
      }
      case "turn.failed": {
        const message = asRecord(event.error)?.message;
        lastError = typeof message === "string" ? message : "turn failed";
        break;
      }
      case "error":
        if (typeof event.message === "string") lastError = event.message;
        break;
    }
  }
  if (!run.completed && lastError !== undefined) run.error = lastError;
  else if (!run.completed) run.error = "no turn.completed event";
  return run;
}

/** List prices assumed for the cost estimate, USD per million tokens. */
export interface Prices {
  input: number;
  cachedInput: number;
  output: number;
}

/**
 * Deliberately high defaults, so the cap stops early rather than late. A
 * ChatGPT login is billed by plan, not per token; the estimate then only
 * bounds how much work one run may do.
 */
export const DEFAULT_PRICES: Prices = { input: 5, cachedInput: 0.5, output: 30 };

export function estimateCostUsd(usage: CodexUsage, prices: Prices = DEFAULT_PRICES): number {
  const uncached = Math.max(0, usage.inputTokens - usage.cachedInputTokens);
  return (uncached * prices.input + usage.cachedInputTokens * prices.cachedInput + usage.outputTokens * prices.output) / 1_000_000;
}
