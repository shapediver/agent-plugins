// Probe for the M1 plan (D24, to verify): can the Geometry Backend's `GET /api/v2/model/{id}`
// (GetModel) give a model's parameter, output and export definitions without opening a session?
//
// Run it yourself in a terminal, never from an agent shell:
//
//   node tools/probes/model-definitions.ts <model slug or id>
//
// It asks for the access key ID and secret with echo off (never put them on the command line or
// in an environment variable), then, for the model:
//   1. reads the definitions through GetModel with tokens for a few scope sets, and
//   2. reads them through a session (what `get_model_interface` does today), which it closes again,
// and prints only counts, field names and whether both paths give the same interface. It prints
// no token, key or URL with a ticket. Nothing here ships in the plugin.

import { ServerContext } from "../../servers/shapediver-mcp/src/context.ts";
import { summarizeInterface } from "../../servers/shapediver-mcp/src/session.ts";
import { backendFor, withOnlineSession } from "../../servers/shapediver-mcp/src/tools/common.ts";

type Rec = Record<string, unknown>;

async function promptHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) throw new Error("run this in a terminal: it reads the key with echo off");
  process.stderr.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return await new Promise<string>((resolve, reject) => {
    let value = "";
    const done = (): void => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write("\n");
    };
    const onData = (data: string): void => {
      for (const ch of data) {
        if (ch === "\r" || ch === "\n") {
          done();
          resolve(value.trim());
          return;
        }
        if (ch === "\u0003") {
          done();
          reject(new Error("cancelled"));
          return;
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

function count(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (typeof value === "object" && value !== null) return Object.keys(value).length;
  return 0;
}

function firstFields(value: unknown): string[] {
  const first = Array.isArray(value) ? value[0] : typeof value === "object" && value !== null ? Object.values(value)[0] : undefined;
  return typeof first === "object" && first !== null ? Object.keys(first).sort() : [];
}

/** The summarized interface wraps each list as `{ items, total, truncated }`; a raw answer does not. */
function listOf(value: unknown): unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "items" in value ? (value as { items: unknown }).items : value;
}

function shape(label: string, interfaceOf: Rec): void {
  const p = listOf(interfaceOf["parameters"]);
  const o = listOf(interfaceOf["outputs"]);
  const e = listOf(interfaceOf["exports"]);
  console.log(`  ${label}: parameters ${count(p)}, outputs ${count(o)}, exports ${count(e)}`);
  if (count(p) > 0) console.log(`    parameter fields: ${firstFields(p).join(", ")}`);
}

async function main(): Promise<number> {
  const ref = process.argv[2];
  if (ref === undefined || ref.startsWith("-")) {
    console.error("usage: node tools/probes/model-definitions.ts <model slug or id>");
    return 2;
  }
  for (const name of ["SHAPEDIVER_ACCESS_KEY_ID", "SHAPEDIVER_ACCESS_KEY_SECRET"]) {
    if (process.env[name] !== undefined) {
      console.error(`${name} is set in this shell; unset it and enter the key at the prompt instead.`);
      return 2;
    }
  }
  const id = await promptHidden("Access key ID (hidden): ");
  const secret = await promptHidden("Access key secret (hidden): ");
  const ctx = new ServerContext({ env: { SHAPEDIVER_ACCESS_KEY_ID: id, SHAPEDIVER_ACCESS_KEY_SECRET: secret } });
  const connection = ctx.connection();
  if (!connection.ok) {
    console.error("not connected:", JSON.stringify(connection.outcome.data));
    return 1;
  }
  const platform = connection.platform;
  const model = await platform.ownModel(ref);
  console.log(`model: ${String(model["slug"])} (status ${String(model["status"])})`);

  let viaModel: Rec | undefined;
  for (const scope of [["group.view"], ["group.view", "group.export"], ["group.analytics"]]) {
    try {
      const { client, guids } = await backendFor(ctx, platform, [String(model["id"])], scope);
      const gb = (await client.call("GET", `/api/v2/model/${encodeURIComponent(guids[0] ?? String(model["guid"]))}`)) as Rec;
      console.log(`GetModel with token scope [${scope.join(", ")}]: top-level fields ${Object.keys(gb).sort().join(", ")}`);
      shape("definitions in the answer", gb);
      if (viaModel === undefined && count(gb["parameters"]) + count(gb["outputs"]) + count(gb["exports"]) > 0) viaModel = summarizeInterface(gb);
    } catch (error) {
      console.log(`GetModel with token scope [${scope.join(", ")}]: failed: ${ctx.redactor.redact(error instanceof Error ? error.message : String(error))}`);
    }
  }

  console.log("Session (what get_model_interface does today; closed again):");
  const viaSession = await withOnlineSession(ctx, platform, ref, ["group.view"], async (s) => summarizeInterface(s.response));
  shape("definitions from the session", viaSession);

  if (viaModel === undefined) {
    console.log("Result: GetModel returned no definitions with these scopes; the session stays needed.");
    return 0;
  }
  const same = JSON.stringify(viaModel) === JSON.stringify(viaSession);
  console.log(`Result: the summarized interface from GetModel is ${same ? "IDENTICAL to" : "DIFFERENT from"} the one from the session.`);
  if (!same) {
    for (const key of ["parameters", "outputs", "exports"]) {
      const a = JSON.stringify(viaModel[key]);
      const b = JSON.stringify(viaSession[key]);
      console.log(`  ${key}: ${a === b ? "same" : "differs"}`);
    }
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
