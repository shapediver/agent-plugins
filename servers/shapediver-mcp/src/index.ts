// Entry point of the bundled server (plugins/shapediver/server/index.mjs).
//
//   node index.mjs          start the stdio MCP server
//   node index.mjs status   print the connection status for a session-start hook

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ServerContext } from "./context.ts";
import { logLine } from "./redact.ts";
import { createServer } from "./server.ts";
import { statusLines } from "./status.ts";

async function main(argv: readonly string[]): Promise<void> {
  const command = argv[0];
  if (command === "status") {
    const lines = await statusLines({ env: process.env }).catch(() => ["ShapeDiver: status unavailable"]);
    // Exit once the lines are flushed (pipes can be asynchronous), without waiting for timers.
    process.stdout.write(`${lines.join("\n")}\n`, () => process.exit(0));
    return;
  }
  if (command !== undefined) {
    process.stderr.write("usage: node index.mjs [status]\n");
    process.exit(2);
  }
  const ctx = new ServerContext({ env: process.env });
  const server = createServer(ctx);
  process.on("uncaughtException", (error) => logLine(ctx.redactor, `uncaught: ${error.stack ?? error.message}`));
  process.on("unhandledRejection", (error) => logLine(ctx.redactor, `unhandled: ${error instanceof Error ? error.stack ?? error.message : String(error)}`));
  await server.connect(new StdioServerTransport());
}

await main(process.argv.slice(2));
