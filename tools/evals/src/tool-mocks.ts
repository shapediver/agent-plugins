// Tool mocks for Claude eval runs (M1 plan, D19 and card C4).
//
// `claude plugin eval` starts no plugin MCP server without a mock. Its built-in mocks live in
// `<eval dir>/mocks/<server>/`: `<tool>.md` answers the tool it is named after (a bare body is the
// canned answer) and `_tools.json` holds a saved `tools/list` answer, so the model sees the real
// tool names, descriptions and schemas. `<server>` is the server's key in the plugin's `.mcp.json`.
//
// This module builds that folder for the two Claude runners:
//   - `_tools.json` is the bundled server's own `tools/list` answer, asked afresh on every run
//     (never a hand-written copy);
//   - every listed tool gets an eval-wide answer: the server's own "not connected" result, taken
//     from `notConnected()` in the server's results.ts, so a run sees the tools as in a fresh
//     install without an account. A case can override one tool with a mock of its own.
//
// Per-case answers (confirmed on Claude Code 2.1.333 with a pilot, 2026-12-03): the mocks of a case
// are layered over the eval-wide ones. `claude plugin eval` reads `mocks/` of every folder from the eval
// dir down to the case's own folder, and a later layer wins per tool and per `_tools.json`. So
// `<eval dir>/<case id>/mocks/shapediver-local/<tool>.md` overrides `<eval dir>/mocks/shapediver-local/<tool>.md`
// for that case only; tools it does not name keep the eval-wide answer. The case refers to nothing: the folder
// is the link. In evals.json a case with `setup: "shapediver-tools"` lists them as `mocks` (tool name to answer
// object); writeTaskCases (tasks.ts) writes them there.
//
// A case that assumes a connected account (it mocks `whoami`) must not meet "not connected" from a tool it
// leaves out: that would contradict `whoami`. For such a case writeTaskCases (tasks.ts) writes, for every tool
// the case does not mock, the server's own answer for an unknown model or an empty result
// (`connectedFallbacks` below, built from the server's `errorOutcome` and the shapes its tools return).
//
// Nothing here ships in the plugin. The server is started without any key variable
// (`withoutShapeDiverVariables`), and no mock or fixture holds a secret.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_DIR, REPO_ROOT } from "../../build/src/paths.ts";
import { ApiError } from "../../../servers/shapediver-mcp/src/http.ts";
import { errorOutcome, notConnected } from "../../../servers/shapediver-mcp/src/results.ts";
import { withoutShapeDiverVariables } from "./cli-common.ts";

/** The server's key in the plugin's `.mcp.json`, and with it the name of the mock folder. */
export const MOCK_SERVER = "shapediver-local";
/** Folder of the built-in mocks inside an eval dir. */
export const MOCKS_DIR = "mocks";
/** Saved `tools/list` answer inside the server's mock folder. */
export const TOOLS_FILE = "_tools.json";
const REQUEST_TIMEOUT_MS = 20_000;
const PROTOCOL_VERSION = "2025-06-18";

export interface ListedTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
  [key: string]: unknown;
}

/** The bundled server inside the plugin; it is gitignored and built by `npm run build:server`. */
export function bundledServer(root: string = REPO_ROOT): string {
  return join(root, PLUGIN_DIR, "server", "index.mjs");
}

/**
 * Starts the bundle over stdio without any ShapeDiver variable, sends `initialize` and
 * `tools/list`, and returns the `tools/list` result (`{ tools: [...] }`).
 */
export async function listServerTools(server: string = bundledServer(), env: NodeJS.ProcessEnv = process.env): Promise<{ tools: ListedTool[] }> {
  if (!existsSync(server)) throw new Error(`the bundled server is missing (${server}); run npm run build:server first`);
  const child = spawn(process.execPath, [server], { stdio: ["pipe", "pipe", "ignore"], env: withoutShapeDiverVariables(env) });
  try {
    return await new Promise<{ tools: ListedTool[] }>((resolve, reject) => {
      let buffer = "";
      const timer = setTimeout(() => reject(new Error(`the server did not answer tools/list within ${REQUEST_TIMEOUT_MS / 1000}s`)), REQUEST_TIMEOUT_MS);
      const send = (message: Record<string, unknown>): void => void child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
      const fail = (error: Error): void => {
        clearTimeout(timer);
        reject(error);
      };
      child.on("error", (error) => fail(new Error(`could not start the server: ${error.message}`)));
      child.on("exit", (code, signal) => fail(new Error(`the server exited (${code ?? signal}) before it answered tools/list`)));
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        buffer += chunk;
        for (let newline = buffer.indexOf("\n"); newline >= 0; newline = buffer.indexOf("\n")) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (line === "") continue;
          let message: { id?: number; result?: unknown; error?: { message?: string } };
          try {
            message = JSON.parse(line) as typeof message;
          } catch {
            continue;
          }
          if (message.error !== undefined) return fail(new Error(`the server answered an error: ${message.error.message ?? "unknown"}`));
          if (message.id === 1) {
            send({ method: "notifications/initialized" });
            send({ id: 2, method: "tools/list" });
          } else if (message.id === 2) {
            clearTimeout(timer);
            try {
              resolve(toolsOf(message.result));
            } catch (error) {
              reject(error);
            }
          }
        }
      });
      send({ id: 1, method: "initialize", params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "shapediver-eval-tool-mocks", version: "0.0.0" } } });
    });
  } finally {
    child.kill();
  }
}

function toolsOf(result: unknown): { tools: ListedTool[] } {
  const tools = (result as { tools?: unknown } | undefined)?.tools;
  if (!Array.isArray(tools) || tools.length === 0) throw new Error("the server's tools/list answer has no tools");
  for (const tool of tools) {
    if (typeof (tool as { name?: unknown } | null)?.name !== "string") throw new Error("the server's tools/list answer has a tool without a name");
  }
  return { tools: tools as ListedTool[] };
}

/** The server's own "not connected" answer as the canned mock body (what a fresh install returns). */
export function notConnectedAnswer(): string {
  return `${JSON.stringify(notConnected("credentials_absent").data)}\n`;
}

/** Tools that take a model and fail with the server's own 404 shape for a model the account does not have. */
const MODEL_TOOLS = ["get_model", "get_model_interface", "compute", "export", "list_saved_states", "get_embed_links", "get_computation_stats", "export_computation_log", "get_session_analytics"];

/**
 * What a tool answers in a connected case that does not mock it, as canned bodies: the server's
 * not-found error (from `errorOutcome`, hint included) for the tools that take a model, and the empty
 * result of the listing tools. `whoami` has none (a connected case mocks it itself).
 */
export function connectedFallbacks(): ReadonlyMap<string, string> {
  const notFound = `${JSON.stringify(errorOutcome(new ApiError(404, "GET", "/api/v1/models/<model>", "model not found")).data)}\n`;
  const answers = new Map<string, string>(MODEL_TOOLS.map((tool) => [tool, notFound]));
  const empty = (items: unknown[]) => ({ items, total: items.length, truncated: false });
  answers.set("list_models", `${JSON.stringify({ models: [], next_offset: null })}\n`);
  answers.set("list_notifications", `${JSON.stringify({ notifications: empty([]), complete: true })}\n`);
  answers.set(
    "get_credit_usage",
    `${JSON.stringify({
      scope: "user",
      granularity: "month",
      period: { from: "", to: "" },
      total_credits: 0,
      rows: empty([]),
      complete: true,
      still_aggregating: false,
      notes: ["`credits` per row is the billable figure; `loading_credits` (model loading) is not part of it."],
    })}\n`,
  );
  return answers;
}

export interface ToolMocks {
  /** The saved `tools/list` answer. */
  tools: { tools: ListedTool[] };
  /** Tool name to canned answer. */
  answers: ReadonlyMap<string, string>;
}

/**
 * Which act skill each tool belongs to, read from the tool's own description ("Open the
 * shapediver-models skill before the first call", M1 plan D23). Tools that name no skill to open
 * (`whoami`) are left out. Used by the routing graders for D25: an account request may be answered
 * with its skill's tools without opening the skill.
 */
export function toolSkills(tools: readonly ListedTool[]): Map<string, string> {
  const skills = new Map<string, string>();
  for (const tool of tools) {
    const skill = /\bOpen the (shapediver-[a-z0-9-]+) skill\b/.exec(tool.description ?? "")?.[1];
    if (skill !== undefined) skills.set(tool.name, skill);
  }
  return skills;
}

/** Asks the bundled server for its tools and pairs each with the "not connected" answer. */
export async function buildToolMocks(server?: string, env?: NodeJS.ProcessEnv): Promise<ToolMocks> {
  const tools = await listServerTools(server, env);
  const answer = notConnectedAnswer();
  return { tools, answers: new Map(tools.tools.map((tool) => [tool.name, answer])) };
}

/** Writes `<evalDir>/mocks/shapediver-local/` (`_tools.json` and one `<tool>.md` per tool). Returns that folder. */
export function writeToolMocks(evalDir: string, mocks: ToolMocks): string {
  const dir = join(evalDir, MOCKS_DIR, MOCK_SERVER);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, TOOLS_FILE), `${JSON.stringify(mocks.tools, null, 2)}\n`);
  for (const [name, answer] of mocks.answers) {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`tool name ${JSON.stringify(name)} cannot name a mock file (letters, digits, "_" and "-" only)`);
    writeFileSync(join(dir, `${name}.md`), answer);
  }
  return dir;
}
