// Geometry Backend session work shared by the online and the local target:
// interface summaries, parameter mapping, compute and export with polling.
// Results are summaries and download links, never raw geometry.

import type { BackendClient, BackendRecord } from "./backend.ts";
import { TIMEOUTS } from "./config.ts";
import { capList, text, ToolInputError } from "./results.ts";

type Rec = Record<string, unknown>;

export interface OpenSession {
  readonly client: BackendClient;
  readonly sessionId: string;
  readonly response: BackendRecord;
}

function record(value: unknown): Rec {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : {};
}

function entries(map: unknown): Rec[] {
  return Object.entries(record(map)).map(([id, v]) => ({ id, ...record(v) }));
}

function groupName(value: unknown): string | null {
  const g = record(value);
  return typeof g["name"] === "string" ? g["name"] : null;
}

export function summarizeInterface(response: BackendRecord): Rec {
  const parameters = entries(response["parameters"])
    .sort((a, b) => Number(a["order"] ?? 0) - Number(b["order"] ?? 0))
    .map((p) => ({
      id: p["id"],
      name: text(p["name"]),
      displayname: text(p["displayname"]),
      type: p["type"],
      visualization: p["visualization"],
      min: p["min"],
      max: p["max"],
      decimalplaces: p["decimalplaces"],
      choices: Array.isArray(p["choices"]) ? capList((p["choices"] as unknown[]).map((c) => text(c, 100)), 50) : undefined,
      defval: text(p["defval"], 300),
      hidden: p["hidden"],
      group: groupName(p["group"]),
      tooltip: text(p["tooltip"], 200),
    }));
  const outputs = entries(response["outputs"]).map((o) => ({
    id: o["id"],
    name: text(o["name"]),
    displayname: text(o["displayname"]),
    hidden: o["hidden"],
    chunks: Array.isArray(o["chunks"]) ? (o["chunks"] as unknown[]).length : 0,
    group: groupName(o["group"]),
  }));
  const exports = entries(response["exports"]).map((e) => ({
    id: e["id"],
    name: text(e["name"]),
    displayname: text(e["displayname"]),
    type: e["type"],
    hidden: e["hidden"],
    group: groupName(e["group"]),
  }));
  return {
    parameters: capList(parameters, 150),
    outputs: capList(outputs, 100),
    exports: capList(exports, 100),
  };
}

/**
 * Maps parameter values given by id, name or display name to the ids the
 * backend expects, as strings. Unknown keys are an input error.
 */
export function mapParameters(response: BackendRecord, values: Readonly<Record<string, unknown>>): Record<string, string> {
  const defs = entries(response["parameters"]);
  const out: Record<string, string> = {};
  const unknown: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    const def = defs.find((d) => d["id"] === key) ?? defs.find((d) => d["name"] === key) ?? defs.find((d) => d["displayname"] === key);
    if (!def) {
      unknown.push(key);
      continue;
    }
    out[String(def["id"])] = typeof value === "string" ? value : JSON.stringify(value);
  }
  if (unknown.length > 0) {
    throw new ToolInputError(`unknown parameters: ${unknown.map((k) => JSON.stringify(k).slice(0, 80)).join(", ")}; call get_model_interface for the parameter ids and names`);
  }
  return out;
}

function delayOf(item: Rec): number {
  const d = item["delay"];
  return typeof d === "number" && d > 0 ? d : 0;
}

export function summarizeOutputs(outputs: unknown): Rec[] {
  return entries(outputs).map((o) => {
    const content = Array.isArray(o["content"]) ? (o["content"] as Rec[]) : [];
    return {
      id: o["id"],
      name: text(o["name"]),
      displayname: text(o["displayname"]),
      status_computation: o["status_computation"],
      status_collect: o["status_collect"],
      msg: text(o["msg"]),
      pending: delayOf(o) > 0,
      bbmin: o["bbmin"],
      bbmax: o["bbmax"],
      content: capList(
        content.map((c) => ({
          format: c["format"],
          size: c["size"],
          contentType: c["contentType"],
          name: text(c["name"], 200),
          href: typeof c["href"] === "string" ? c["href"] : undefined,
          // Data outputs carry their value directly; keep it short.
          data: c["data"] !== undefined ? text(c["data"], 1000) : undefined,
        })),
        20,
      ),
    };
  });
}

export function summarizeExports(exports: unknown): Rec[] {
  return entries(exports).map((e) => {
    const content = Array.isArray(e["content"]) ? (e["content"] as Rec[]) : [];
    const result = record(e["result"]);
    return {
      id: e["id"],
      name: text(e["name"]),
      displayname: text(e["displayname"]),
      status_computation: e["status_computation"],
      status_collect: e["status_collect"],
      msg: text(e["msg"]),
      filename: text(e["filename"], 200),
      pending: delayOf(e) > 0,
      downloads: capList(
        content.map((c) => ({ format: c["format"], size: c["size"], contentType: c["contentType"], href: c["href"] })),
        20,
      ),
      result: Object.keys(result).length > 0 ? { msg: text(result["msg"]), err: text(result["err"]) } : undefined,
    };
  });
}

/** Polls `.../cache` while any item is still delayed, until done or the deadline. */
async function settle(
  first: Rec,
  key: "outputs" | "exports",
  poll: (pending: Rec[]) => Promise<Rec>,
  sleep: (ms: number) => Promise<void>,
  now: () => number,
): Promise<{ items: Rec; timedOut: boolean }> {
  const items: Rec = { ...record(first[key]) };
  const deadline = now() + TIMEOUTS.computeWait;
  for (;;) {
    const pending = entries(items).filter((i) => delayOf(i) > 0);
    if (pending.length === 0) return { items, timedOut: false };
    const wait = Math.min(Math.max(...pending.map(delayOf)), 5000);
    if (now() + wait > deadline) return { items, timedOut: true };
    await sleep(wait);
    const next = record((await poll(pending))[key]);
    for (const [id, value] of Object.entries(next)) items[id] = value;
  }
}

export interface Timing {
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
}

export async function computeOutputs(session: OpenSession, parameters: Record<string, string>, timing: Timing): Promise<Rec> {
  const path = `/api/v2/session/${encodeURIComponent(session.sessionId)}`;
  const first = await session.client.call("PUT", `${path}/output`, undefined, parameters);
  const { items, timedOut } = await settle(
    first,
    "outputs",
    (pending) =>
      session.client.call(
        "PUT",
        `${path}/output/cache`,
        undefined,
        Object.fromEntries(pending.map((p) => [String(p["id"]), String(p["version"] ?? "")])),
      ),
    timing.sleep,
    timing.now,
  );
  return { outputs: summarizeOutputs(items), timed_out: timedOut };
}

export function findExport(response: BackendRecord, ref: string): string {
  const defs = entries(response["exports"]);
  const def = defs.find((d) => d["id"] === ref) ?? defs.find((d) => d["name"] === ref) ?? defs.find((d) => d["displayname"] === ref);
  if (!def) throw new ToolInputError(`unknown export ${JSON.stringify(ref).slice(0, 80)}; call get_model_interface for the export ids and names`);
  return String(def["id"]);
}

export async function runExport(session: OpenSession, exportId: string, parameters: Record<string, string>, timing: Timing): Promise<Rec> {
  const path = `/api/v2/session/${encodeURIComponent(session.sessionId)}`;
  const body = { parameters, exports: [exportId] };
  const first = await session.client.call("PUT", `${path}/export`, undefined, body);
  const { items, timedOut } = await settle(first, "exports", () => session.client.call("PUT", `${path}/export/cache`, undefined, body), timing.sleep, timing.now);
  const all = summarizeExports(items);
  return { export: all.find((e) => e["id"] === exportId) ?? null, timed_out: timedOut };
}

export async function closeSession(session: OpenSession): Promise<void> {
  try {
    await session.client.call("POST", `/api/v2/session/${encodeURIComponent(session.sessionId)}/close`);
  } catch {
    // Closing is hygiene; idle sessions expire on their own.
  }
}

export function sessionIdOf(response: BackendRecord): string {
  const id = response["sessionId"];
  if (typeof id !== "string" || id === "") throw new Error("the Geometry Backend returned no session id");
  return id;
}
