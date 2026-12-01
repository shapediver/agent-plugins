import assert from "node:assert/strict";
import { chmodSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkSkills, markdownLinkTargets } from "../src/checks/skills-lint.ts";
import { makeBuiltRepo, writeFile } from "./fixtures.ts";

const SKILLS = "plugins/shapediver/skills";

function skill(name: string, fields: Record<string, string | undefined> = {}, body = "Body.\n"): string {
  const frontmatter = { name, description: `Use this skill when testing ${name}.`, license: "MIT", ...fields };
  const lines = Object.entries(frontmatter)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
  return `---\n${lines.join("\n")}\n---\n\n${body}`;
}

/** A fixture with two valid skills that link to each other. */
async function repoWithSkills(): Promise<string> {
  const root = await makeBuiltRepo();
  writeFile(root, `${SKILLS}/alpha/SKILL.md`, skill("alpha", {}, "See [beta](../beta/SKILL.md) and [ref](references/api.md#auth).\n"));
  writeFile(root, `${SKILLS}/alpha/references/api.md`, "# API\n\n[Docs](https://example.com) [top](#api)\n");
  writeFile(root, `${SKILLS}/beta/SKILL.md`, skill("beta", {}, "Back to [alpha][a].\n\n[a]: ../alpha/SKILL.md\n"));
  return root;
}

async function errors(root: string): Promise<string> {
  return (await checkSkills({ root })).errors.join("\n");
}

test("passes on valid skills", async () => {
  assert.deepEqual((await checkSkills({ root: await repoWithSkills() })).errors, []);
});

test("passes with no skills", async () => {
  const out = await checkSkills({ root: await makeBuiltRepo() });
  assert.deepEqual(out.errors, []);
});

test("fails when the name differs from the folder", async () => {
  const root = await repoWithSkills();
  writeFile(root, `${SKILLS}/alpha/SKILL.md`, skill("alfa"));
  assert.match(await errors(root), /name "alfa" must equal the folder name "alpha"/);
});

test("fails when the description is missing", async () => {
  const root = await repoWithSkills();
  writeFile(root, `${SKILLS}/alpha/SKILL.md`, skill("alpha", { description: undefined }));
  assert.match(await errors(root), /description missing/);
});

test("fails when the description is too long", async () => {
  const root = await repoWithSkills();
  writeFile(root, `${SKILLS}/alpha/SKILL.md`, skill("alpha", { description: "x".repeat(1025) }));
  assert.match(await errors(root), /1025 characters; at most 1024/);
});

test("fails when the body is larger than Antigravity loads", async () => {
  const root = await repoWithSkills();
  writeFile(root, `${SKILLS}/alpha/SKILL.md`, skill("alpha", {}, `${"x".repeat(24000)}\n`));
  assert.equal(await errors(root), "");
  writeFile(root, `${SKILLS}/alpha/SKILL.md`, skill("alpha", {}, "x".repeat(24001)));
  assert.match(await errors(root), /body is 24001 bytes; at most 24000/);
});

test("fails when the licence is missing", async () => {
  const root = await repoWithSkills();
  writeFile(root, `${SKILLS}/alpha/SKILL.md`, skill("alpha", { license: undefined }));
  assert.match(await errors(root), /license missing/);
});

test("fails when SKILL.md or its frontmatter is missing", async () => {
  const root = await repoWithSkills();
  rmSync(join(root, `${SKILLS}/beta/SKILL.md`));
  writeFile(root, `${SKILLS}/alpha/SKILL.md`, "# No frontmatter\n");
  const text = await errors(root);
  assert.match(text, /beta\/SKILL\.md: missing/);
  assert.match(text, /alpha\/SKILL\.md: missing YAML frontmatter/);
});

for (const prefix of ["mcp__shapediver__whoami", "shapediver_shapediver-local_whoami"]) {
  test(`fails on the client-specific tool name ${prefix}`, async () => {
    const root = await repoWithSkills();
    writeFile(root, `${SKILLS}/alpha/references/tools.md`, `Call \`${prefix}\` first.\n`);
    assert.match(await errors(root), /references\/tools\.md:1: client-specific tool prefix/);
  });
}

test("fails on a broken relative link", async () => {
  const root = await repoWithSkills();
  writeFile(root, `${SKILLS}/alpha/references/more.md`, "[gone](missing.md)\n");
  assert.match(await errors(root), /link "missing\.md" does not resolve/);
});

test("fails on a link that leaves skills/", async () => {
  const root = await repoWithSkills();
  writeFile(root, `${SKILLS}/alpha/references/more.md`, "[plan](../../../plugin.json)\n");
  assert.match(await errors(root), /leaves skills\//);
});

test("ignores links inside code", async () => {
  const root = await repoWithSkills();
  writeFile(root, `${SKILLS}/alpha/references/code.md`, "```js\nconst a = [x](missing.md);\n```\n\nInline `[y](gone.md)`.\n");
  assert.deepEqual((await checkSkills({ root })).errors, []);
});

test("fails on an executable file", { skip: process.platform === "win32" }, async () => {
  const root = await repoWithSkills();
  writeFile(root, `${SKILLS}/alpha/scripts/run.sh`, "echo hi\n");
  chmodSync(join(root, `${SKILLS}/alpha/scripts/run.sh`), 0o755);
  assert.match(await errors(root), /scripts\/run\.sh: executable file inside skills/);
});

for (const name of ["claude.md", "Agents.md", "GEMINI.md", "gemini.md"]) {
  test(`fails on a file named ${name}`, async () => {
    const root = await repoWithSkills();
    writeFile(root, `${SKILLS}/alpha/${name}`, "x\n");
    assert.match(await errors(root), /named like a client instruction file/);
  });
}

test("fails on an instruction file name outside skills too", async () => {
  const root = await repoWithSkills();
  writeFile(root, "docs/claude.md", "x\n");
  assert.match(await errors(root), /docs\/claude\.md: named like a client instruction file/);
});

test("allows the root CLAUDE.md and AGENTS.md only", async () => {
  const root = await repoWithSkills();
  writeFile(root, "CLAUDE.md", "@AGENTS.md\n");
  writeFile(root, "AGENTS.md", "# AGENTS.md\n");
  assert.deepEqual((await checkSkills({ root })).errors, []);
  writeFile(root, "plugins/AGENTS.md", "x\n");
  assert.match(await errors(root), /plugins\/AGENTS\.md: named like a client instruction file/);
});

test("markdownLinkTargets finds inline, image and reference links", () => {
  const text = '[a](one.md) ![img](two.png "title") [b](<three four.md>)\n\n[ref]: five.md\n';
  assert.deepEqual(markdownLinkTargets(text), ["one.md", "two.png", "three four.md", "five.md"]);
});
