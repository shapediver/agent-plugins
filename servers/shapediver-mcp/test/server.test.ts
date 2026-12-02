import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CAPABILITIES_URI, locateManifest, readVersionResource, VERSION_NOTES_URI } from "../src/grasshopper/manifest.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createServer, registerVersionResources } from "../src/server.ts";
import { statusLines } from "../src/status.ts";
import { connectedAccount } from "./fixtures.ts";
import { CONNECTED_ENV, KEY_SECRET, makeContext, MockFetch, NOW, platformToken } from "./helpers.ts";

async function connect(ctx = makeContext(null, { env: {} })) {
  const server = createServer(ctx);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

describe("MCP server", () => {
  it("lists 13 tools with schemas and annotations over MCP", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    assert.equal(tools.length, 13);
    const log = tools.find((t) => t.name === "export_computation_log");
    assert.deepEqual(log?.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true });
    assert.ok((log?.inputSchema.required ?? []).includes("confirm"));
    const stats = tools.find((t) => t.name === "get_computation_stats");
    assert.deepEqual(stats?.annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: true });
    await client.close();
  });

  it("answers tool calls with structured content", async () => {
    const client = await connect();
    const result = await client.callTool({ name: "whoami", arguments: {} });
    assert.equal((result.structuredContent as Record<string, unknown>)["connected"], false);
    await client.close();
  });

  it("lists no resources and no target input while the local target is off (D21)", async () => {
    const client = await connect();
    assert.deepEqual(client.getServerCapabilities()?.resources, undefined);
    const { tools } = await client.listTools();
    for (const name of ["get_model_interface", "compute", "export"]) {
      const props = Object.keys(tools.find((t) => t.name === name)?.inputSchema.properties ?? {});
      assert.ok(props.includes("model") && !props.includes("target"), name);
    }
    assert.doesNotMatch(client.getInstructions() ?? "", /local/i);
    await client.close();
  });

  it("serves the version resources as not available when registered", async () => {
    const server = new McpServer({ name: "test", version: "0.0.0" });
    registerVersionResources(server, makeContext(null, { env: {} }));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    const { resources } = await client.listResources();
    assert.deepEqual(resources.map((r) => r.uri).sort(), [CAPABILITIES_URI, VERSION_NOTES_URI]);
    const read = await client.readResource({ uri: CAPABILITIES_URI });
    const body = JSON.parse(String((read.contents[0] as { text: string }).text)) as Record<string, unknown>;
    assert.equal(body["available"], false);
    assert.match(String(body["reason"]), /Not available/);
    await client.close();
  });
});

describe("version resources", () => {
  it("has no manifest location until the Grasshopper plugin defines it", async () => {
    assert.equal(locateManifest({}), null);
    let reads = 0;
    const body = await readVersionResource("version-notes", {}, async () => {
      reads++;
      return "";
    });
    assert.equal(body.available, false);
    assert.equal(reads, 0);
  });
});

describe("status command", () => {
  it("prints 'not connected' when credentials are absent", async () => {
    assert.deepEqual(await statusLines({ env: { SHAPEDIVER_ACCESS_KEY_ID: "${SHAPEDIVER_ACCESS_KEY_ID}", SHAPEDIVER_ACCESS_KEY_SECRET: "" } }), ["ShapeDiver: not connected"]);
  });

  it("explains an unconfigured OAuth client", async () => {
    assert.deepEqual(await statusLines({ env: CONNECTED_ENV, clientId: "" }), ["ShapeDiver: not connected (OAuth client not configured)"]);
  });

  it("prints account and expiry without secrets", async () => {
    const lines = await statusLines({ env: CONNECTED_ENV, clientId: "test-client", fetch: connectedAccount().fetch, now: () => NOW });
    assert.deepEqual(lines, ["ShapeDiver: connected as designer", `ShapeDiver: session token expires ${new Date(NOW + 3600_000).toISOString()}`]);
    assert.ok(!lines.join("\n").includes(KEY_SECRET) && !lines.join("\n").includes(platformToken));
  });

  it("gives up quickly when the network hangs", async () => {
    const hang = new MockFetch().on("POST", /oauth/, () => new Promise(() => undefined));
    const started = Date.now();
    const lines = await statusLines({ env: CONNECTED_ENV, clientId: "test-client", fetch: hang.fetch }, 100);
    assert.ok(Date.now() - started < 1000);
    assert.match(lines[0] ?? "", /^ShapeDiver: connection not checked \(the sign-in took longer than 0.1 s\); the account tools sign in when first used$/);
  });

  it("redacts the reason of a failed sign-in", async () => {
    const failing = new MockFetch().on("POST", /oauth/, { status: 401, body: { error: "invalid_grant", error_description: `bad key ${KEY_SECRET}` } });
    const lines = await statusLines({ env: CONNECTED_ENV, clientId: "test-client", fetch: failing.fetch });
    assert.ok(!lines.join("").includes(KEY_SECRET));
    assert.match(lines[0] ?? "", /HTTP 401/);
  });
});
