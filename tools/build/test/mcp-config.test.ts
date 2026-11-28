import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkMcpConfig, hookFileProblems, literalSecrets, secretProblem } from "../src/checks/mcp-config.ts";
import type { JsonObject } from "../src/json.ts";
import { REPO_ROOT } from "../src/paths.ts";
import { fixtureMcp, fixtureOverrides, fixtureSource, makeBuiltRepo, writeJson } from "./fixtures.ts";

const errors = async (root: string): Promise<string> => (await checkMcpConfig({ root })).errors.join("\n");

function mcpWithEnv(env: Record<string, string>): JsonObject {
  const mcp = fixtureMcp();
  ((mcp.mcpServers as JsonObject)["shapediver-local"] as JsonObject).env = env;
  return mcp;
}

test("passes on a built fixture", async () => {
  assert.deepEqual((await checkMcpConfig({ root: await makeBuiltRepo() })).errors, []);
});

test("passes on the repository", async () => {
  assert.deepEqual((await checkMcpConfig({ root: REPO_ROOT })).errors, []);
});

test("the Claude manifest may reference user_config", async () => {
  const root = await makeBuiltRepo();
  assert.match(readFileSync(join(root, "plugins/shapediver/.claude-plugin/plugin.json"), "utf8"), /\$\{user_config\.access_key_secret\}/);
  assert.doesNotMatch(await errors(root), /\.claude-plugin\/plugin\.json/);
});

test("the generated .mcp.json carries no user_config reference", async () => {
  const root = await makeBuiltRepo(fixtureSource(), fixtureOverrides(), mcpWithEnv({ LOG_LEVEL: "info" }));
  assert.doesNotMatch(readFileSync(join(root, "plugins/shapediver/.mcp.json"), "utf8"), /\$\{user_config/);
  assert.doesNotMatch(await errors(root), /\.mcp\.json/);
});

test("fails when the shared .mcp.json references user_config", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "plugins/shapediver/.mcp.json", {
    mcpServers: { "shapediver-local": { type: "stdio", command: "node", args: ["x"], env: { SHAPEDIVER_ACCESS_KEY_ID: "${user_config.access_key_id}" } } },
  });
  assert.match(await errors(root), /plugins\/shapediver\/\.mcp\.json: references \$\{user_config/);
});

test("fails when Antigravity's mcp_config.json references user_config", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "plugins/shapediver/mcp_config.json", {
    mcpServers: { "shapediver-local": { command: "node", args: ["x"], env: { SHAPEDIVER_ACCESS_KEY_ID: "${user_config.access_key_id}" } } },
  });
  assert.match(await errors(root), /plugins\/shapediver\/mcp_config\.json: references \$\{user_config/);
});

test("fails on a literal secret in mcp_config.json", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "plugins/shapediver/mcp_config.json", {
    mcpServers: { "shapediver-local": { command: "node", args: ["x"], env: { SHAPEDIVER_ACCESS_KEY_SECRET: "plain" } } },
  });
  assert.match(await errors(root), /mcp_config\.json \/mcpServers\/shapediver-local\/env\/SHAPEDIVER_ACCESS_KEY_SECRET: secret-like setting/);
});

test("fails when the portable mcp.json references user_config", async () => {
  const root = await makeBuiltRepo(fixtureSource(), fixtureOverrides(), mcpWithEnv({ SHAPEDIVER_PLATFORM_URL: "${user_config.platform_url}" }));
  assert.match(await errors(root), /plugins\/shapediver\/mcp\.json: references \$\{user_config/);
});

test("fails on a literal value under a secret-like env name", async () => {
  const root = await makeBuiltRepo(fixtureSource(), fixtureOverrides(), mcpWithEnv({ SHAPEDIVER_ACCESS_KEY_SECRET: "not-a-reference" }));
  const found = await errors(root);
  assert.match(found, /mcp\.json \/mcpServers\/shapediver-local\/env\/SHAPEDIVER_ACCESS_KEY_SECRET: secret-like setting/);
  assert.doesNotMatch(found, /not-a-reference/, "the value is never echoed");
});

test("fails on a token-like literal under any env name", async () => {
  const root = await makeBuiltRepo(fixtureSource(), fixtureOverrides(), mcpWithEnv({ MODE: "notasecret1notasecret2notasecret3" }));
  assert.match(await errors(root), /env\/MODE: value looks like a literal credential/);
});

test("environment references and plain settings pass", async () => {
  const root = await makeBuiltRepo(
    fixtureSource(),
    fixtureOverrides(),
    mcpWithEnv({ SHAPEDIVER_ACCESS_KEY_SECRET: "${SHAPEDIVER_ACCESS_KEY_SECRET}", LOG_LEVEL: "info", SHAPEDIVER_PLATFORM_URL: "https://app.shapediver.com" }),
  );
  assert.deepEqual((await checkMcpConfig({ root })).errors, []);
});

test("secretProblem and literalSecrets", () => {
  assert.equal(secretProblem("API_TOKEN", "${user_config.token}"), undefined);
  assert.equal(secretProblem("Authorization", "Bearer ${TOKEN}"), undefined);
  assert.equal(secretProblem("API_TOKEN", ""), undefined);
  assert.match(secretProblem("Authorization", "Bearer abc") ?? "", /secret-like/);
  assert.match(secretProblem("X", "abcdefghij0123456789abcdef") ?? "", /literal credential/);
  assert.equal(secretProblem("X", "https://app.shapediver.com/abcdefghij0123456789"), undefined);
  assert.deepEqual(literalSecrets("f.json", { server: { headers: { "X-Api-Key": "plain" } } }), [
    "f.json /server/headers/X-Api-Key: secret-like setting must be a single ${...} reference filled by the client or the environment, never a literal",
  ]);
});

test("checks the .mcpb manifest env too", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "packaging/mcpb/manifest.json", { server: { mcp_config: { env: { SHAPEDIVER_ACCESS_KEY_SECRET: "plain" } } } });
  assert.match(await errors(root), /packaging\/mcpb\/manifest\.json \/server\/mcp_config\/env\/SHAPEDIVER_ACCESS_KEY_SECRET/);
});

test("fails when the Claude hooks path is outside client-hooks/claude/", async () => {
  const overrides = { ...fixtureOverrides(), claude: { displayName: "ShapeDiver", hooks: "./config/hooks.json" } };
  assert.match(await errors(await makeBuiltRepo(fixtureSource(), overrides)), /\/hooks: "\.\/config\/hooks\.json" must be under \.\/client-hooks\/claude\//);
});

test("fails on a hooks path that climbs out of client-hooks/claude/", async () => {
  const overrides = { ...fixtureOverrides(), claude: { displayName: "ShapeDiver", hooks: "./client-hooks/claude/../other/hooks.json" } };
  assert.match(await errors(await makeBuiltRepo(fixtureSource(), overrides)), /must be under/);
});

test("fails on inline hooks in the Claude manifest", async () => {
  const overrides = { ...fixtureOverrides(), claude: { displayName: "ShapeDiver", hooks: { SessionStart: [] } } };
  assert.match(await errors(await makeBuiltRepo(fixtureSource(), overrides)), /inline hooks are not allowed/);
});

test("fails when another manifest declares hooks", async () => {
  const overrides = { ...fixtureOverrides(), grok: { hooks: "./client-hooks/claude/hooks.json" } };
  assert.match(await errors(await makeBuiltRepo(fixtureSource(), overrides)), /\.grok-plugin\/plugin\.json: declares "hooks"/);
});

test("fails when the referenced hook file is missing", async () => {
  const root = await makeBuiltRepo();
  rmSync(join(root, "plugins/shapediver/client-hooks/claude/hooks.json"));
  assert.match(await errors(root), /does not exist/);
});

test("fails on a shell-form command hook", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "plugins/shapediver/client-hooks/claude/hooks.json", {
    hooks: { SessionStart: [{ hooks: [{ type: "command", command: "node \"${CLAUDE_PLUGIN_ROOT}/x.mjs\"" }] }] },
  });
  assert.match(await errors(root), /\/hooks\/SessionStart\/0\/hooks\/0: command hooks must use exec form/);
});

test("hookFileProblems requires the hooks wrapper", () => {
  assert.deepEqual(hookFileProblems("h.json", { SessionStart: [] }), ['h.json: must wrap the event map in a top-level "hooks" object']);
});
