// Shared test fixtures: a minimal but complete source manifest and a
// temporary repository laid out like the real one.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build } from "../src/generate.ts";
import type { JsonObject } from "../src/json.ts";
import { CLAUDE_HOOKS, OVERRIDES_DIR, SOURCE_MANIFEST, SOURCE_MCP } from "../src/paths.ts";

export function fixtureSource(version = "1.2.3"): JsonObject {
  return {
    $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    name: "shapediver",
    version,
    description: "Fixture description.",
    author: { name: "ShapeDiver", url: "https://www.shapediver.com" },
    homepage: "https://help.shapediver.com",
    repository: "https://github.com/shapediver/agent-plugins",
    license: "MIT",
    keywords: ["shapediver"],
    extensions: {
      "com.openai": {
        interface: {
          displayName: "ShapeDiver",
          category: "Design",
          composerIcon: "./assets/icon.svg",
          logo: "./assets/logo.svg",
        },
        onboardingSkill: "./skills/shapediver-setup/SKILL.md",
      },
    },
  };
}

/** The source MCP configuration as M1 ships it. */
export function fixtureMcp(): JsonObject {
  return {
    $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
    mcpServers: {
      "shapediver-local": { type: "stdio", command: "node", args: ["${PLUGIN_ROOT}/server/index.mjs"] },
    },
  };
}

/** Claude's hook file as M1 ships it. */
export function fixtureHooks(): JsonObject {
  return {
    hooks: {
      SessionStart: [
        {
          hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/client-hooks/claude/status.mjs"], timeout: 10 }],
        },
      ],
    },
  };
}

export function fixtureOverrides(): Record<string, JsonObject> {
  return {
    claude: { displayName: "ShapeDiver" },
    antigravity: {
      displayName: "ShapeDiver",
      logo: "./assets/logo.svg",
      suggestedPrompts: ["First prompt", "Second prompt"],
    },
    grok: {},
  };
}

export function writeFile(root: string, path: string, content: string): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

export function writeJson(root: string, path: string, value: unknown): void {
  writeFile(root, path, `${JSON.stringify(value, null, 2)}\n`);
}

/** Creates a temporary repository with the source manifest, the source MCP configuration and override files. */
export function makeFixtureRepo(source: JsonObject = fixtureSource(), overrides = fixtureOverrides(), mcp: JsonObject = fixtureMcp()): string {
  const root = mkdtempSync(join(tmpdir(), "sd-build-test-"));
  writeJson(root, SOURCE_MANIFEST, source);
  writeJson(root, SOURCE_MCP, mcp);
  for (const [client, override] of Object.entries(overrides)) {
    writeJson(root, `${OVERRIDES_DIR}/${client}.json`, override);
  }
  return root;
}

/** A fixture repository after `npm run build`, with asset and hook files in place. */
export async function makeBuiltRepo(
  source: JsonObject = fixtureSource(),
  overrides = fixtureOverrides(),
  mcp: JsonObject = fixtureMcp(),
): Promise<string> {
  const root = makeFixtureRepo(source, overrides, mcp);
  writeFile(root, "plugins/shapediver/assets/logo.svg", "<svg/>\n");
  writeFile(root, "plugins/shapediver/assets/icon.svg", "<svg/>\n");
  writeJson(root, CLAUDE_HOOKS, fixtureHooks());
  writeFile(root, "plugins/shapediver/client-hooks/claude/status.mjs", "process.exitCode = 0;\n");
  build(root);
  return root;
}
