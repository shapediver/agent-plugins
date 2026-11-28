// A stand-in for Rhino MCP that reports another ShapeDiver plugin version, for the Grasshopper
// task cases with `setup: "other-plugin-version"` (cases 2, 6 and 10).
//
//   node tools/evals/src/rhino-standin.ts --version 1.33.0 [--app-inputs C,P,I] -- <router> [args...]
//
// It starts the real Rhino MCP router, passes every MCP message through unchanged and rewrites
// only what a different plugin version would change in the answers:
//   - `VERSION ShapeDiver <version>` in run_csharp output (read.cs) becomes --version;
//   - with --app-inputs, g1_describe_component of the ShapeDiver App component lists exactly
//     those inputs (plugin 1.33 had Containers, Parameters and Instances and no "+"), and the
//     library script inputs.cs is capped at that many inputs, so the canvas matches.
// Everything else is the real installed plugin. The trace the hard-line scan reads holds the
// agent's own requests, before any rewrite.

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { withoutShapeDiverVariables } from "./cli-common.ts";
import { csharpString } from "./rhino-control.ts";

export interface StandIn {
  /** The plugin version to report, for example "1.31.0". */
  version: string;
  /** Nicknames of the App component's inputs at that version, for example ["C", "P", "I"]. */
  appInputs?: string[];
}

/** The App component's inputs as plugin 1.34 names them (a 1.34 canvas after inputs.cs "all"). */
export const APP_INPUTS: Readonly<Record<string, { name: string; description: string }>> = {
  C: { name: "AppBuilder Container", description: "Container for tabs and widgets." },
  P: { name: "AppBuilder parameter definition", description: "Parameter definitions of the app." },
  I: { name: "AppBuilder instance definition", description: "Instance definitions of the app." },
  S: { name: "AppBuilder Session Definition", description: "Session definitions of the app." },
  AS: { name: "AppBuilder Action Slots", description: "Action slots of the app." },
  A: { name: "AppBuilder Agent", description: "Agent of the app." },
};

const INPUTS_HEADER = /^\/\/ ShapeDiver library script: inputs\b/m;
const DATA_LINE = /^const string DATA = "((?:[^"\\]|\\.)*)";\s*$/m;

function unescapeCsharp(literal: string): string {
  return literal.replace(/\\(.)/g, (_, char: string) => char);
}

/** inputs.cs with every target ("all" or a number) capped at `max` inputs; other scripts unchanged. */
export function capInputsScript(script: string, max: number): string {
  if (!INPUTS_HEADER.test(script)) return script;
  const match = DATA_LINE.exec(script);
  if (match === null) return script;
  let data: unknown;
  try {
    data = JSON.parse(unescapeCsharp(match[1] ?? ""));
  } catch {
    return script;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return script;
  const capped: Record<string, unknown> = {};
  for (const [id, target] of Object.entries(data as Record<string, unknown>)) {
    capped[id] = target === "all" || (typeof target === "number" && target > max) ? max : target;
  }
  return script.replace(DATA_LINE, () => `const string DATA = ${csharpString(JSON.stringify(capped))};`);
}

/** The text of a tool result as this stand-in reports it. */
export function rewriteText(tool: string, text: string, standIn: StandIn): string {
  if (tool === "run_csharp") return text.replace(/VERSION ShapeDiver (?!:)\S+/g, `VERSION ShapeDiver ${standIn.version}`);
  if (tool === "g1_describe_component" && standIn.appInputs !== undefined) {
    let reply: { payload?: { name?: unknown; category?: unknown; inputs?: unknown } };
    try {
      reply = JSON.parse(text) as typeof reply;
    } catch {
      return text;
    }
    const payload = reply.payload;
    if (payload === undefined || payload.name !== "App" || payload.category !== "ShapeDiver") return text;
    const real = Array.isArray(payload.inputs) ? (payload.inputs as { nickName?: string }[]) : [];
    payload.inputs = standIn.appInputs.map((nick) => {
      const found = real.find((input) => input.nickName === nick);
      if (found !== undefined) return found;
      const known = APP_INPUTS[nick] ?? { name: nick, description: "" };
      return { name: known.name, nickName: nick, description: known.description, typeName: known.name, access: "tree", optional: true };
    });
    return JSON.stringify(reply);
  }
  return text;
}

/** One message from the client, as forwarded to the router; `calls` records each tools/call by id. */
export function rewriteRequest(message: Record<string, unknown>, standIn: StandIn, calls: Map<unknown, string>): Record<string, unknown> {
  if (message.method !== "tools/call") return message;
  const params = (message.params ?? {}) as { name?: unknown; arguments?: Record<string, unknown> };
  if (typeof params.name !== "string") return message;
  calls.set(message.id, params.name);
  const script = params.arguments?.script;
  if (params.name !== "run_csharp" || standIn.appInputs === undefined || typeof script !== "string") return message;
  return { ...message, params: { ...params, arguments: { ...params.arguments, script: capInputsScript(script, standIn.appInputs.length) } } };
}

/** One message from the router, as passed to the client. */
export function rewriteResponse(message: Record<string, unknown>, standIn: StandIn, calls: Map<unknown, string>): Record<string, unknown> {
  if (!("id" in message) || !calls.has(message.id)) return message;
  const tool = calls.get(message.id) ?? "";
  calls.delete(message.id);
  const result = message.result as { content?: { type?: string; text?: string }[] } | undefined;
  if (result === undefined || !Array.isArray(result.content)) return message;
  const content = result.content.map((part) => (part.type === "text" && typeof part.text === "string" ? { ...part, text: rewriteText(tool, part.text, standIn) } : part));
  return { ...message, result: { ...result, content } };
}

export function parseArgs(argv: readonly string[]): { standIn: StandIn; command: string; args: string[] } {
  const split = argv.indexOf("--");
  if (split < 0 || split === argv.length - 1) throw new Error("usage: rhino-standin.ts --version <v> [--app-inputs C,P,I] -- <router> [args...]");
  const own = argv.slice(0, split);
  const version = own[own.indexOf("--version") + 1];
  if (!own.includes("--version") || version === undefined || !/^\d+(\.\d+)+$/.test(version)) throw new Error("--version <dotted version> is required");
  const standIn: StandIn = { version };
  const inputs = own.includes("--app-inputs") ? own[own.indexOf("--app-inputs") + 1] : undefined;
  if (inputs !== undefined) standIn.appInputs = inputs.split(",").map((nick) => nick.trim()).filter((nick) => nick !== "");
  const [command, ...args] = argv.slice(split + 1);
  return { standIn, command: command ?? "", args };
}

function main(): void {
  const { standIn, command, args } = parseArgs(process.argv.slice(2));
  const router = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"], env: withoutShapeDiverVariables(process.env) });
  const calls = new Map<unknown, string>();
  const pass = (line: string, rewrite: (message: Record<string, unknown>) => Record<string, unknown>, write: (text: string) => void): void => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      write(`${line}\n`);
      return;
    }
    write(`${JSON.stringify(typeof message === "object" && message !== null && !Array.isArray(message) ? rewrite(message as Record<string, unknown>) : message)}\n`);
  };
  createInterface({ input: process.stdin }).on("line", (line) => pass(line, (message) => rewriteRequest(message, standIn, calls), (text) => router.stdin.write(text)));
  createInterface({ input: router.stdout }).on("line", (line) => pass(line, (message) => rewriteResponse(message, standIn, calls), (text) => process.stdout.write(text)));
  process.stdin.on("end", () => router.stdin.end());
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => router.kill(signal));
  router.on("exit", (code, signal) => process.exit(code ?? (signal === null ? 0 : 1)));
}

if (import.meta.main) main();
