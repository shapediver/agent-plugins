import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import {
  FORBIDDEN_PLUGIN_PATHS,
  GENERATED_PATHS,
  applyOverride,
  assertAllowedOutputPath,
  build,
  generate,
  loadInputs,
  writeOutputs,
} from "../src/generate.ts";
import type { GeneratorInputs } from "../src/generate.ts";
import { deepMerge } from "../src/json.ts";
import { fixtureOverrides, fixtureSource, makeFixtureRepo, writeJson } from "./fixtures.ts";

function inputs(version?: string): GeneratorInputs {
  return { source: fixtureSource(version), overrides: fixtureOverrides() };
}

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
      "plugins/shapediver/.antigravity-plugin/plugin.json",
      "plugins/shapediver/.claude-plugin/plugin.json",
      "plugins/shapediver/.grok-plugin/plugin.json",
    ]);
  });

  test("Claude plugin manifest", () => {
    const text = generate(inputs()).get("plugins/shapediver/.claude-plugin/plugin.json");
    assert.equal(
      text,
      `${JSON.stringify(
        {
          name: "shapediver",
          displayName: "ShapeDiver",
          version: "1.2.3",
          description: "Fixture description.",
          author: { name: "ShapeDiver", url: "https://www.shapediver.com" },
          homepage: "https://help.shapediver.com",
          repository: "https://github.com/shapediver/agent-plugins",
          license: "MIT",
        },
        null,
        2,
      )}\n`,
    );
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
    assert.throws(() => generate({ source, overrides: {} }), /category is required/);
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
    assert.equal(claude.version, "9.8.7");
    assert.equal(grok.version, "9.8.7");
    assert.equal(market.plugins[0].version, "9.8.7");
    for (const text of outputs.values()) assert.doesNotMatch(text, /1\.2\.3/);
  });

  test("a missing source version is an error", () => {
    const source = fixtureSource();
    delete source.version;
    assert.throws(() => generate({ source, overrides: {} }), /"version" must be a semantic version/);
  });

  test("a version that is not semantic is an error", () => {
    for (const version of ["not-semver", "1.2", "v1.2.3", "01.2.3"]) {
      assert.throws(() => generate({ source: fixtureSource(version), overrides: {} }), /semantic version/, version);
    }
    for (const version of ["0.0.0", "1.2.3-beta.1", "1.2.3+build.5"]) {
      assert.doesNotThrow(() => generate({ source: fixtureSource(version), overrides: {} }), version);
    }
  });
});

describe("overrides", () => {
  for (const key of ["name", "version"]) {
    for (const client of ["claude", "antigravity", "grok"] as const) {
      test(`${client} override cannot set ${key}`, () => {
        const overrides = { ...fixtureOverrides(), [client]: { [key]: "changed" } };
        assert.throws(() => generate({ source: fixtureSource(), overrides }), new RegExp(`must not set "${key}"`));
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
    const grok = JSON.parse(generate({ source: fixtureSource(), overrides }).get("plugins/shapediver/.grok-plugin/plugin.json") ?? "");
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
