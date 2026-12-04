import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { REPO_ROOT } from "../../build/src/paths.ts";
import {
  describeExpectation,
  type Expectation,
  filterCases,
  isCorrect,
  loadCases,
  NONE_GROUP,
  pluginSkills,
  queryCases,
  readJsonFile,
  routingCases,
} from "../src/cases.ts";

const FIXTURE = fileURLToPath(new URL("./fixtures/routing-cases.json", import.meta.url));

test("routing cases convert to expectations and groups", () => {
  const cases = routingCases(readJsonFile(FIXTURE));
  assert.equal(cases.length, 4);
  assert.deepEqual(cases[0], {
    id: "routing-001-embed-my-shapediver-model-in-my",
    query: "Embed my ShapeDiver model in my website",
    expect: { type: "skill", skill: "shapediver-appbuilder" },
    source: "routing",
    group: "shapediver-appbuilder",
    kind: "build",
  });
  assert.deepEqual(cases[3]?.expect, { type: "none" });
  assert.equal(cases[3]?.group, NONE_GROUP);
});

test("routing cases reject malformed entries", () => {
  assert.throws(() => routingCases({}), /expected an array/);
  assert.throws(() => routingCases([{ query: "", expected_skill: null }]), /query must be/);
  assert.throws(() => routingCases([{ query: "q", expected_skill: 3 }]), /expected_skill must be/);
});

test("eval_queries convert to skill / not-skill expectations", () => {
  const cases = queryCases("shapediver-viewer", [
    { query: "use the viewer", should_trigger: true },
    { query: "bake a cake", should_trigger: false },
  ]);
  assert.deepEqual(
    cases.map((c) => [c.id, c.expect, c.group]),
    [
      ["shapediver-viewer-001-yes", { type: "skill", skill: "shapediver-viewer" }, "shapediver-viewer"],
      ["shapediver-viewer-002-no", { type: "not", skill: "shapediver-viewer" }, "shapediver-viewer"],
    ],
  );
  assert.throws(() => queryCases("x", [{ query: "q" }]), /should_trigger must be a boolean/);
});

test("eval_queries also_accept adds other routes to a should_trigger case", () => {
  const [both] = queryCases("shapediver-platform-backend", [
    { query: "query my models using the SDK", should_trigger: true, also_accept: ["shapediver-models"] },
  ]);
  assert.deepEqual(both?.expect, { type: "skill", skill: "shapediver-platform-backend", alsoAccept: ["shapediver-models"] });
  assert.throws(() => queryCases("x", [{ query: "q", should_trigger: false, also_accept: ["y"] }]), /also_accept needs should_trigger true/);
  assert.throws(() => queryCases("x", [{ query: "q", should_trigger: true, also_accept: [] }]), /also_accept must be/);
  assert.throws(() => queryCases("x", [{ query: "q", should_trigger: true, also_accept: "y" }]), /also_accept must be/);
  assert.throws(() => queryCases("x", [{ query: "q", should_trigger: true, also_accept: ["x"] }]), /also_accept must be/);
});

test("readJsonFile strips a byte order mark", () => {
  const dir = mkdtempSync(join(tmpdir(), "evals-test-"));
  const file = join(dir, "bom.json");
  writeFileSync(file, "﻿[1]");
  assert.deepEqual(readJsonFile(file), [1]);
});

test("loadCases reads routing cases and every eval_queries.json; missing routing file warns", () => {
  const root = mkdtempSync(join(tmpdir(), "evals-test-"));
  mkdirSync(join(root, "evals", "skill-a"), { recursive: true });
  mkdirSync(join(root, "evals", "tools"), { recursive: true });
  writeFileSync(join(root, "evals", "skill-a", "eval_queries.json"), JSON.stringify([{ query: "a", should_trigger: true }]));
  const warnings: string[] = [];
  const cases = loadCases({ root, warn: (message) => warnings.push(message) });
  assert.deepEqual(cases.map((c) => c.id), ["skill-a-001-yes"]);
  assert.match(warnings.join("\n"), /no routing cases/);

  const both = loadCases({ root, routingFile: FIXTURE });
  assert.equal(both.length, 5);
  assert.equal(loadCases({ root, routingFile: FIXTURE, source: "routing" }).length, 4);
  assert.equal(loadCases({ root, routingFile: FIXTURE, source: "queries" }).length, 1);
});

test("the repository's eval_queries.json files load", () => {
  const cases = loadCases({ root: REPO_ROOT, source: "queries" });
  assert.ok(cases.length > 50);
  assert.ok(cases.some((c) => c.group === "shapediver-router"));
});

test("filterCases matches substrings, globs and limits", () => {
  const cases = routingCases(readJsonFile(FIXTURE));
  assert.deepEqual(filterCases(cases, "embed").map((c) => c.id), ["routing-001-embed-my-shapediver-model-in-my"]);
  assert.equal(filterCases(cases, "routing-00*").length, 4);
  assert.equal(filterCases(cases, "*capital*").length, 1);
  assert.equal(filterCases(cases, undefined, 2).length, 2);
  assert.equal(filterCases(cases, "nothing").length, 0);
});

test("isCorrect accepts only the route: expected skill, router optional, nothing else", () => {
  const known = [
    "shapediver-router",
    "shapediver-appbuilder",
    "shapediver-appbuilder-fork",
    "shapediver-platform-backend",
    "shapediver-geometry-backend",
    "shapediver-platform-geometry-workflows",
    "shapediver-setup",
  ];
  const platform = { type: "skill", skill: "shapediver-platform-backend" } as const;
  assert.equal(isCorrect(platform, ["shapediver-router", "shapediver-platform-backend"], known), true);
  // A clear request may open its skill directly; the order is not checked.
  assert.equal(isCorrect(platform, ["shapediver-platform-backend"], known), true);
  assert.equal(isCorrect(platform, ["shapediver-platform-backend", "shapediver-router"], known), true);
  // An act request that also loads a build skill fails, and so does a missing or extra skill.
  assert.equal(isCorrect({ type: "skill", skill: "shapediver-router" }, ["shapediver-router", "shapediver-platform-backend"], known), false);
  assert.equal(isCorrect(platform, ["shapediver-router"], known), false);
  assert.equal(isCorrect(platform, ["shapediver-platform-backend", "shapediver-geometry-backend"], known), false);
  // The workflows skill may read both backend skills after it.
  const workflows = { type: "skill", skill: "shapediver-platform-geometry-workflows" } as const;
  const parts = ["shapediver-platform-geometry-workflows", "shapediver-platform-backend", "shapediver-geometry-backend"];
  assert.equal(isCorrect(workflows, ["shapediver-router", ...parts], known), true);
  assert.equal(isCorrect(workflows, [...parts, "shapediver-setup"], known), false);
  // The App Builder family router may sit in between; setup may open directly.
  const fork = { type: "skill", skill: "shapediver-appbuilder-fork" } as const;
  assert.equal(isCorrect(fork, ["shapediver-router", "shapediver-appbuilder", "shapediver-appbuilder-fork"], known), true);
  assert.equal(isCorrect({ type: "skill", skill: "shapediver-setup" }, ["shapediver-setup"], known), true);
  // The App Builder family entry also counts when one family skill opens directly, but not two.
  const family = { type: "skill", skill: "shapediver-appbuilder" } as const;
  assert.equal(isCorrect(family, ["shapediver-appbuilder-fork"], known), true);
  assert.equal(isCorrect(family, ["shapediver-router"], known), false);
  assert.equal(isCorrect(family, ["shapediver-appbuilder-fork", "shapediver-platform-backend"], known), false);
  // A router query may hand over to one other route, not to two.
  const router = { type: "skill", skill: "shapediver-router", handoff: true } as const;
  assert.equal(isCorrect(router, ["shapediver-router", "shapediver-appbuilder", "shapediver-appbuilder-fork"], known), true);
  assert.equal(isCorrect(router, ["shapediver-router", "shapediver-platform-geometry-workflows", "shapediver-geometry-backend"], known), true);
  assert.equal(isCorrect(router, ["shapediver-router", "shapediver-platform-backend", "shapediver-setup"], known), false);
  assert.equal(isCorrect(router, ["shapediver-platform-backend"], known), false);
  // Skills outside the plugin are ignored.
  assert.equal(isCorrect(platform, ["pdf", "shapediver-router", "shapediver-platform-backend"], known), true);
});

test("isCorrect follows the expectation", () => {
  const known = ["shapediver-router", "shapediver-appbuilder", "shapediver-viewer"];
  assert.equal(isCorrect({ type: "skill", skill: "shapediver-appbuilder" }, ["shapediver-router", "shapediver-appbuilder"], known), true);
  assert.equal(isCorrect({ type: "skill", skill: "shapediver-appbuilder" }, ["shapediver-router"], known), false);
  assert.equal(isCorrect({ type: "not", skill: "shapediver-viewer" }, ["shapediver-appbuilder"], known), true);
  assert.equal(isCorrect({ type: "not", skill: "shapediver-viewer" }, ["shapediver-viewer"], known), false);
  assert.equal(isCorrect({ type: "none" }, ["some-other-skill"], known), true);
  assert.equal(isCorrect({ type: "none" }, ["shapediver-router"], known), false);
});

test("isCorrect with alsoAccept passes along the expected route or an accepted one", () => {
  const known = ["shapediver-router", "shapediver-models", "shapediver-platform-backend", "shapediver-setup"];
  const both: Expectation = { type: "skill", skill: "shapediver-platform-backend", alsoAccept: ["shapediver-models"] };
  assert.equal(isCorrect(both, ["shapediver-platform-backend"], known), true);
  assert.equal(isCorrect(both, ["shapediver-models"], known), true);
  assert.equal(isCorrect(both, ["shapediver-router", "shapediver-models"], known), true);
  assert.equal(isCorrect(both, [], known), false);
  assert.equal(isCorrect(both, ["shapediver-models", "shapediver-setup"], known), false);
  assert.equal(describeExpectation(both), "routes to shapediver-platform-backend or shapediver-models");
});

test("pluginSkills lists the shipped skills", () => {
  const skills = pluginSkills(join(REPO_ROOT, "plugins", "shapediver"));
  assert.ok(skills.includes("shapediver-router"));
  assert.ok(skills.includes("shapediver-appbuilder"));
});
