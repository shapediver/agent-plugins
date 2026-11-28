import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import {
  FORBIDDEN_PLUGIN_PATHS,
  GENERATED_PATHS,
  KEY_SETTINGS,
  applyOverride,
  assertAllowedOutputPath,
  build,
  generate,
  loadInputs,
  writeOutputs,
} from "../src/generate.ts";
import type { GeneratorInputs } from "../src/generate.ts";
import { deepMerge } from "../src/json.ts";
import type { JsonObject } from "../src/json.ts";
import { ANTIGRAVITY_MCP, CLAUDE_MCP } from "../src/paths.ts";
import { fixtureMcp, fixtureOverrides, fixtureSource, makeFixtureRepo, writeJson } from "./fixtures.ts";

function inputs(version?: string, mcp: JsonObject = fixtureMcp()): GeneratorInputs {
  return { source: fixtureSource(version), mcp, overrides: fixtureOverrides() };
}

const USER_CONFIG_ENV = {
  SHAPEDIVER_ACCESS_KEY_ID: "${user_config.access_key_id}",
  SHAPEDIVER_ACCESS_KEY_SECRET: "${user_config.access_key_secret}",
  SHAPEDIVER_PLATFORM_URL: "${user_config.platform_url}",
};

function output(path: string, version?: string): unknown {
  const text = generate(inputs(version)).get(path);
  assert.ok(text !== undefined, `missing output ${path}`);
  return JSON.parse(text);
}

describe("outputs", () => {
  test("generates exactly the known paths", () => {
    assert.deepEqual([...generate(inputs()).keys()], [...GENERATED_PATHS]);
    assert.deepEqual([...GENERATED_PATHS].sort(), [
      ".agents/plugins/marketplace.json",
      ".claude-plugin/marketplace.json",
      ".grok-plugin/marketplace.json",
      "packaging/mcpb/manifest.json",
      "plugins/shapediver/.antigravity-plugin/plugin.json",
      "plugins/shapediver/.claude-plugin/plugin.json",
      "plugins/shapediver/.grok-plugin/plugin.json",
      "plugins/shapediver/.mcp.json",
      "plugins/shapediver/mcp_config.json",
    ]);
  });

  test("Claude plugin manifest", () => {
    const text = generate(inputs()).get("plugins/shapediver/.claude-plugin/plugin.json");
    const manifest = JSON.parse(text ?? "{}");
    assert.deepEqual(Object.keys(manifest), [
      "name",
      "displayName",
      "version",
      "description",
      "author",
      "homepage",
      "repository",
      "license",
      "userConfig",
      "mcpServers",
      "hooks",
    ]);
    assert.deepEqual({ ...manifest, userConfig: undefined }, {
      name: "shapediver",
      displayName: "ShapeDiver",
      version: "1.2.3",
      description: "Fixture description.",
      author: { name: "ShapeDiver", url: "https://www.shapediver.com" },
      homepage: "https://help.shapediver.com",
      repository: "https://github.com/shapediver/agent-plugins",
      license: "MIT",
      userConfig: undefined,
      mcpServers: {
        "shapediver-local": {
          type: "stdio",
          command: "node",
          args: ["${CLAUDE_PLUGIN_ROOT}/server/index.mjs"],
          env: USER_CONFIG_ENV,
        },
      },
      hooks: "./client-hooks/claude/hooks.json",
    });
  });

  test("Claude manifest's shapediver-local env has exactly the three key mappings", () => {
    const manifest = output("plugins/shapediver/.claude-plugin/plugin.json") as { mcpServers: Record<string, { env: JsonObject }> };
    assert.deepEqual(Object.keys(manifest.mcpServers["shapediver-local"]?.env ?? {}), [
      "SHAPEDIVER_ACCESS_KEY_ID",
      "SHAPEDIVER_ACCESS_KEY_SECRET",
      "SHAPEDIVER_PLATFORM_URL",
    ]);
    assert.deepEqual(manifest.mcpServers["shapediver-local"]?.env, USER_CONFIG_ENV);
  });

  test("Claude userConfig: optional fields, the secret sensitive, platform URL defaulted", () => {
    const { userConfig } = output("plugins/shapediver/.claude-plugin/plugin.json") as { userConfig: Record<string, Record<string, unknown>> };
    assert.deepEqual(Object.keys(userConfig), ["access_key_id", "access_key_secret", "platform_url"]);
    for (const option of Object.values(userConfig)) {
      assert.equal(option.type, "string");
      assert.equal(typeof option.title, "string");
      assert.match(String(option.description), /\S/);
      assert.equal(option.required, undefined, "Claude Code fields stay optional so the skills work without an account");
      for (const key of Object.keys(option)) assert.ok(["type", "title", "description", "sensitive", "default"].includes(key), key);
    }
    assert.equal(userConfig.access_key_secret?.sensitive, true);
    assert.equal(userConfig.access_key_id?.sensitive, undefined);
    assert.equal(userConfig.platform_url?.default, "https://app.shapediver.com");
    assert.match(String(userConfig.access_key_id?.description), /never in a chat/);
    assert.match(String(userConfig.access_key_secret?.description), /never in a chat/);
  });

  test("Claude .mcp.json is client-neutral: CLAUDE_PLUGIN_ROOT, type kept, no key mapping", () => {
    const text = generate(inputs()).get(CLAUDE_MCP) ?? "";
    assert.deepEqual(JSON.parse(text), {
      mcpServers: {
        "shapediver-local": {
          type: "stdio",
          command: "node",
          args: ["${CLAUDE_PLUGIN_ROOT}/server/index.mjs"],
        },
      },
    });
    assert.doesNotMatch(text, /\$\{user_config/);
    assert.doesNotMatch(text, /\$\{PLUGIN_ROOT\}/);
  });

  test("Claude .mcp.json has no $schema", () => {
    assert.equal((output("plugins/shapediver/.mcp.json") as JsonObject).$schema, undefined);
  });

  test("mcp_config.json: Antigravity's file keeps PLUGIN_ROOT, no type, no key mapping", () => {
    const text = generate(inputs()).get(ANTIGRAVITY_MCP) ?? "";
    assert.deepEqual(JSON.parse(text), {
      mcpServers: { "shapediver-local": { command: "node", args: ["${PLUGIN_ROOT}/server/index.mjs"] } },
    });
    assert.doesNotMatch(text, /user_config|CLAUDE_PLUGIN_ROOT|GROK_PLUGIN_ROOT|"type"/);
  });

  test("Grok manifest has no mcpServers", () => {
    assert.equal((output("plugins/shapediver/.grok-plugin/plugin.json") as JsonObject).mcpServers, undefined);
  });

  test("source env is kept; the Claude manifest adds the three mappings on top", () => {
    const mcp = fixtureMcp();
    ((mcp.mcpServers as JsonObject)["shapediver-local"] as JsonObject).env = { LOG_LEVEL: "info" };
    const outputs = generate(inputs(undefined, mcp));
    const claude = JSON.parse(outputs.get(CLAUDE_MCP) ?? "{}");
    assert.deepEqual(claude.mcpServers["shapediver-local"].env, { LOG_LEVEL: "info" });
    const manifest = JSON.parse(outputs.get("plugins/shapediver/.claude-plugin/plugin.json") ?? "{}");
    assert.deepEqual(manifest.mcpServers["shapediver-local"].env, { LOG_LEVEL: "info", ...USER_CONFIG_ENV });
    const antigravity = JSON.parse(outputs.get(ANTIGRAVITY_MCP) ?? "{}");
    assert.deepEqual(antigravity.mcpServers["shapediver-local"].env, { LOG_LEVEL: "info" });
  });

  test("refuses a non-stdio server until M3", () => {
    const mcp = fixtureMcp();
    (mcp.mcpServers as JsonObject).shapediver = { type: "streamable-http", url: "https://mcp.shapediver.com/mcp" };
    assert.throws(() => generate(inputs(undefined, mcp)), /maps only stdio servers until M3/);
  });

  test("requires the shapediver-local server", () => {
    assert.throws(() => generate(inputs(undefined, { $schema: "x", mcpServers: {} })), /"shapediver-local" is required/);
  });

  test("MCP Bundle manifest", () => {
    assert.deepEqual(output("packaging/mcpb/manifest.json"), {
      manifest_version: "0.3",
      name: "shapediver-local",
      display_name: "ShapeDiver",
      version: "1.2.3",
      description: "Fixture description.",
      author: { name: "ShapeDiver", url: "https://www.shapediver.com" },
      homepage: "https://help.shapediver.com",
      repository: { type: "git", url: "https://github.com/shapediver/agent-plugins" },
      license: "MIT",
      keywords: ["shapediver"],
      icon: "icon.png",
      server: {
        type: "node",
        entry_point: "server/index.mjs",
        mcp_config: { command: "node", args: ["${__dirname}/server/index.mjs"], env: USER_CONFIG_ENV },
      },
      compatibility: { runtimes: { node: ">=20.0.0" } },
      user_config: {
        access_key_id: {
          type: "string",
          title: "ShapeDiver access key ID",
          description: KEY_SETTINGS[0]?.description,
          required: true,
        },
        access_key_secret: {
          type: "string",
          title: "ShapeDiver access key secret",
          description: KEY_SETTINGS[1]?.description,
          required: true,
          sensitive: true,
        },
        platform_url: {
          type: "string",
          title: "ShapeDiver platform URL",
          description: KEY_SETTINGS[2]?.description,
          required: false,
          default: "https://app.shapediver.com",
        },
      },
    });
  });

  test("MCP Bundle requires the local server to run node with the bundled entry point", () => {
    const mcp = fixtureMcp();
    ((mcp.mcpServers as JsonObject)["shapediver-local"] as JsonObject).args = ["${PLUGIN_ROOT}/dist/other.mjs"];
    assert.throws(() => generate(inputs(undefined, mcp)), /to be packed as \.mcpb/);
  });

  test("Claude marketplace", () => {
    assert.deepEqual(output(".claude-plugin/marketplace.json"), {
      name: "shapediver",
      owner: { name: "ShapeDiver", url: "https://www.shapediver.com" },
      metadata: { description: "ShapeDiver's plugin for AI assistants: skills for building with ShapeDiver." },
      plugins: [
        {
          name: "shapediver",
          source: "./plugins/shapediver",
          description: "Fixture description.",
          version: "1.2.3",
          category: "design",
        },
      ],
    });
  });

  test("Codex marketplace", () => {
    assert.deepEqual(output(".agents/plugins/marketplace.json"), {
      name: "shapediver",
      interface: { displayName: "ShapeDiver" },
      plugins: [
        {
          name: "shapediver",
          source: { source: "local", path: "./plugins/shapediver" },
          policy: { installation: "AVAILABLE", authentication: "ON_USE" },
          category: "Design",
        },
      ],
    });
  });

  test("Codex marketplace requires a category in the source manifest", () => {
    const source = fixtureSource();
    delete (source.extensions as { "com.openai": { interface: { category?: string } } })["com.openai"].interface.category;
    assert.throws(() => generate({ source, mcp: fixtureMcp(), overrides: {} }), /category is required/);
  });

  test("Antigravity manifest", () => {
    assert.deepEqual(output("plugins/shapediver/.antigravity-plugin/plugin.json"), {
      name: "shapediver",
      displayName: "ShapeDiver",
      version: "1.2.3",
      description: "Fixture description.",
      author: { name: "ShapeDiver", url: "https://www.shapediver.com" },
      homepage: "https://help.shapediver.com",
      repository: "https://github.com/shapediver/agent-plugins",
      license: "MIT",
      keywords: ["shapediver"],
      logo: "./assets/logo.svg",
      suggestedPrompts: ["First prompt", "Second prompt"],
    });
  });

  test("Grok marketplace", () => {
    assert.deepEqual(output(".grok-plugin/marketplace.json"), {
      name: "shapediver",
      description: "ShapeDiver's plugin for AI assistants: skills for building with ShapeDiver.",
      owner: { name: "ShapeDiver" },
      plugins: [
        {
          name: "shapediver",
          version: "1.2.3",
          description: "Fixture description.",
          category: "design",
          author: { name: "ShapeDiver" },
          source: { type: "local", path: "./plugins/shapediver" },
          homepage: "https://help.shapediver.com",
          keywords: ["shapediver"],
        },
      ],
    });
  });

  test("Grok manifest", () => {
    assert.deepEqual(output("plugins/shapediver/.grok-plugin/plugin.json"), {
      name: "shapediver",
      version: "1.2.3",
      description: "Fixture description.",
    });
  });

  test("output is two-space JSON with a trailing newline", () => {
    for (const text of generate(inputs()).values()) {
      assert.ok(text.endsWith("}\n"));
      assert.equal(text, `${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    }
  });
});

describe("version", () => {
  test("propagates from the source manifest to every manifest and marketplace entry", () => {
    const outputs = generate(inputs("9.8.7"));
    const claude = JSON.parse(outputs.get("plugins/shapediver/.claude-plugin/plugin.json") ?? "{}");
    const grok = JSON.parse(outputs.get("plugins/shapediver/.grok-plugin/plugin.json") ?? "{}");
    const market = JSON.parse(outputs.get(".claude-plugin/marketplace.json") ?? "{}");
    const mcpb = JSON.parse(outputs.get("packaging/mcpb/manifest.json") ?? "{}");
    assert.equal(claude.version, "9.8.7");
    assert.equal(grok.version, "9.8.7");
    assert.equal(market.plugins[0].version, "9.8.7");
    assert.equal(mcpb.version, "9.8.7");
    for (const text of outputs.values()) assert.doesNotMatch(text, /1\.2\.3/);
  });

  test("a missing source version is an error", () => {
    const source = fixtureSource();
    delete source.version;
    assert.throws(() => generate({ source, mcp: fixtureMcp(), overrides: {} }), /"version" must be a semantic version/);
  });

  test("a version that is not semantic is an error", () => {
    for (const version of ["not-semver", "1.2", "v1.2.3", "01.2.3"]) {
      assert.throws(() => generate({ source: fixtureSource(version), mcp: fixtureMcp(), overrides: {} }), /semantic version/, version);
    }
    for (const version of ["0.0.0", "1.2.3-beta.1", "1.2.3+build.5"]) {
      assert.doesNotThrow(() => generate({ source: fixtureSource(version), mcp: fixtureMcp(), overrides: {} }), version);
    }
  });
});

describe("overrides", () => {
  for (const key of ["name", "version"]) {
    for (const client of ["claude", "antigravity", "grok"] as const) {
      test(`${client} override cannot set ${key}`, () => {
        const overrides = { ...fixtureOverrides(), [client]: { [key]: "changed" } };
        assert.throws(() => generate({ source: fixtureSource(), mcp: fixtureMcp(), overrides }), new RegExp(`must not set "${key}"`));
      });
    }
  }

  test("objects merge and arrays replace", () => {
    const merged = applyOverride(
      { name: "x", author: { name: "A", url: "u" }, list: [1, 2] },
      { author: { email: "e" }, list: [3] },
      "test",
    );
    assert.deepEqual(merged, { name: "x", author: { name: "A", url: "u", email: "e" }, list: [3] });
  });

  test("deepMerge does not mutate its inputs", () => {
    const base = { a: { b: 1 } };
    const override = { a: { c: 2 } };
    deepMerge(base, override);
    assert.deepEqual(base, { a: { b: 1 } });
    assert.deepEqual(override, { a: { c: 2 } });
  });

  test("an override overrides a derived field", () => {
    const overrides = { ...fixtureOverrides(), grok: { description: "Grok text." } };
    const grok = JSON.parse(generate({ source: fixtureSource(), mcp: fixtureMcp(), overrides }).get("plugins/shapediver/.grok-plugin/plugin.json") ?? "");
    assert.equal(grok.description, "Grok text.");
  });

  test("an override file for an unknown client is an error", () => {
    const root = makeFixtureRepo();
    writeJson(root, "tools/build/overrides/unknown.json", {});
    assert.throws(() => loadInputs(root), /unknown client/);
  });
});

describe("path guard", () => {
  for (const forbidden of FORBIDDEN_PLUGIN_PATHS) {
    const path = `plugins/shapediver/${forbidden.endsWith("/") ? `${forbidden}x.json` : forbidden}`;
    test(`refuses ${path}`, () => {
      assert.throws(() => assertAllowedOutputPath(path), /forbidden plugin path/);
    });
  }

  test("refuses paths outside the repository", () => {
    assert.throws(() => assertAllowedOutputPath("../outside.json"), /outside the repository/);
    assert.throws(() => assertAllowedOutputPath("/etc/passwd"), /outside the repository/);
  });

  test("refuses unknown paths", () => {
    assert.throws(() => assertAllowedOutputPath("plugins/shapediver/other.json"), /not a known generated path/);
  });

  test("writeOutputs refuses the whole batch when one path is forbidden", () => {
    const root = makeFixtureRepo();
    const outputs = new Map(generate(inputs()));
    outputs.set("plugins/shapediver/hooks/hooks.json", "{}\n");
    assert.throws(() => writeOutputs(root, outputs), /forbidden plugin path/);
    assert.throws(() => statSync(join(root, GENERATED_PATHS[0] ?? "")), /ENOENT/);
  });

  test("writeOutputs refuses to write through a symlinked folder or file", () => {
    const outside = mkdtempSync(join(tmpdir(), "sd-outside-"));
    const root = makeFixtureRepo();
    symlinkSync(outside, join(root, "plugins/shapediver/.claude-plugin"));
    assert.throws(() => writeOutputs(root, generate(inputs())), /\.claude-plugin is a symbolic link/);
    assert.deepEqual(readdirSync(outside), []);
    assert.throws(() => statSync(join(root, ".claude-plugin/marketplace.json")), /ENOENT/);

    const fileRoot = makeFixtureRepo();
    const target = join(outside, "target.json");
    writeFileSync(target, "{}\n");
    mkdirSync(join(fileRoot, ".claude-plugin"), { recursive: true });
    symlinkSync(target, join(fileRoot, ".claude-plugin/marketplace.json"));
    assert.throws(() => writeOutputs(fileRoot, generate(inputs())), /marketplace\.json is a symbolic link/);
    assert.equal(readFileSync(target, "utf8"), "{}\n");
  });
});

describe("build", () => {
  test("is idempotent", () => {
    const root = makeFixtureRepo();
    const first = build(root);
    assert.deepEqual(first.sort(), [...GENERATED_PATHS].sort());
    const snapshot = GENERATED_PATHS.map((path) => readFileSync(join(root, path), "utf8"));
    assert.deepEqual(build(root), []);
    assert.deepEqual(
      GENERATED_PATHS.map((path) => readFileSync(join(root, path), "utf8")),
      snapshot,
    );
  });

  test("generate is deterministic", () => {
    assert.deepEqual([...generate(inputs())], [...generate(inputs())]);
  });
});
