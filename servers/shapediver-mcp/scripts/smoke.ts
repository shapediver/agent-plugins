// Starts the bundled server over stdio, lists its tools, checks that it serves no
// resources (the Grasshopper version resources are off in M1, D21) and calls
// whoami without credentials. Fails unless all 13 tools are listed and whoami
// answers "not connected". Run after `npm run build:server`.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const EXPECTED = [
  "whoami",
  "list_models",
  "get_model",
  "get_model_interface",
  "compute",
  "export",
  "list_saved_states",
  "get_embed_links",
  "get_credit_usage",
  "get_computation_stats",
  "export_computation_log",
  "get_session_analytics",
  "list_notifications",
];

const here = dirname(fileURLToPath(import.meta.url));
const server = join(here, "..", "..", "..", "plugins", "shapediver", "server", "index.mjs");

// No ShapeDiver variables reach the child: the smoke test never uses an account.
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("SHAPEDIVER_")) env[k] = v;

const client = new Client({ name: "shapediver-smoke", version: "0.0.0" });
// SMOKE_NODE runs the bundle on another Node binary (CI: Node 20, the plugin's minimum runtime).
const node = process.env.SMOKE_NODE ?? process.execPath;
await client.connect(new StdioClientTransport({ command: node, args: [server], env, stderr: "inherit" }));
try {
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  process.stdout.write(`tools/list: ${names.length} tools: ${names.join(", ")}\n`);
  const missing = EXPECTED.filter((n) => !names.includes(n));
  if (missing.length > 0 || names.length !== EXPECTED.length) throw new Error(`unexpected tool list; missing: ${missing.join(", ") || "none"}`);
  if (client.getServerCapabilities()?.resources !== undefined) throw new Error("the server must serve no resources in M1 (D21)");
  process.stdout.write("resources: none\n");
  const result = await client.callTool({ name: "whoami", arguments: {} });
  const data = result.structuredContent as { connected?: boolean } | undefined;
  if (data?.connected !== false) throw new Error("whoami without credentials must report not connected");
  process.stdout.write("whoami without credentials: not connected\n");
} finally {
  await client.close();
}
