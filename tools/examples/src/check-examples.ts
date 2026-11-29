// Compiles every TypeScript example in the skills against the SDK versions pinned in
// tools/examples/package.json. Run `npm ci --prefix tools/examples` once first.
//
//   node tools/examples/src/check-examples.ts [--skill <name>] [--list-skipped]
//
// Each example becomes its own module under tools/examples/.work/<skill>/ and is compiled
// with that skill's fixtures (tools/examples/fixtures/<skill>.d.ts): typed stand-ins for the
// values an example takes as given, such as an existing session or viewport. Errors are
// reported at the example's line in the skill file. Exit 0: all compile; 1: errors; 2: setup.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { extractExamples, moduleSource, parseDiagnostics, sourceLine } from "./extract.ts";
import type { Example, Preludes } from "./extract.ts";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const EXAMPLES_DIR = join(REPO_ROOT, "tools", "examples");
const SKILLS_DIR = join(REPO_ROOT, "plugins", "shapediver", "skills");
const WORK_DIR = join(EXAMPLES_DIR, ".work");
const FIXTURES_DIR = join(EXAMPLES_DIR, "fixtures");
const TSC = join(REPO_ROOT, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");

export const COMPILER_OPTIONS = {
  target: "es2022",
  module: "esnext",
  moduleResolution: "bundler",
  lib: ["es2023", "dom", "dom.iterable"],
  types: ["node"],
  jsx: "react-jsx",
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  esModuleInterop: true,
  isolatedModules: true,
  // Examples often declare values to show their shape without using them.
  noUnusedLocals: false,
};

interface Located {
  skill: string;
  /** Skill-relative markdown path. */
  source: string;
  example: Example;
  /** File name under .work/<skill>/. */
  moduleName: string;
}

function markdownFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...markdownFiles(full));
    else if (entry.name.endsWith(".md")) out.push(full);
  }
  return out;
}

export function collect(skillsDir: string, only?: string): { located: Located[]; problems: string[] } {
  const located: Located[] = [];
  const problems: string[] = [];
  for (const skill of readdirSync(skillsDir).sort()) {
    if (only !== undefined && skill !== only) continue;
    const skillDir = join(skillsDir, skill);
    if (!existsSync(join(skillDir, "SKILL.md"))) continue;
    for (const file of markdownFiles(skillDir)) {
      const source = relative(skillDir, file).split("\\").join("/");
      const { examples, problems: fileProblems } = extractExamples(readFileSync(file, "utf8"));
      for (const problem of fileProblems) problems.push(`${skill}/${source}:${problem.line}: ${problem.message}`);
      for (const example of examples) {
        const base = source.replace(/\.md$/, "").replace(/[/\\]/g, "__");
        located.push({ skill, source, example, moduleName: `${base}-L${example.fenceLine}.${example.kind}` });
      }
    }
  }
  return { located, problems };
}

function loadPreludes(): Record<string, Preludes> {
  const file = join(FIXTURES_DIR, "preludes.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, Preludes>) : {};
}

function writeProject(skill: string, examples: readonly Located[], preludes: Preludes): string {
  const dir = join(WORK_DIR, skill);
  mkdirSync(dir, { recursive: true });
  for (const item of examples) writeFileSync(join(dir, item.moduleName), moduleSource(item.example, preludes));
  const files = [...examples.map((item) => item.moduleName)];
  for (const fixture of ["common.d.ts", `${skill}.d.ts`]) {
    if (existsSync(join(FIXTURES_DIR, fixture))) files.push(relative(dir, join(FIXTURES_DIR, fixture)).split("\\").join("/"));
  }
  writeFileSync(join(dir, "tsconfig.json"), `${JSON.stringify({ compilerOptions: COMPILER_OPTIONS, files }, null, 2)}\n`);
  return dir;
}

export async function main(argv: readonly string[]): Promise<number> {
  const skillIndex = argv.indexOf("--skill");
  const only = skillIndex >= 0 ? argv[skillIndex + 1] : undefined;
  const listSkipped = argv.includes("--list-skipped");
  if (!existsSync(join(EXAMPLES_DIR, "node_modules", "@shapediver", "viewer"))) {
    console.error("check:examples: SDKs not installed; run `npm ci --prefix tools/examples` first");
    return 2;
  }
  if (!existsSync(TSC)) {
    console.error("check:examples: TypeScript not installed; run `npm ci` first");
    return 2;
  }

  const { located, problems } = collect(SKILLS_DIR, only);
  rmSync(WORK_DIR, { recursive: true, force: true });
  const compiled = located.filter((item) => item.example.skipReason === undefined);
  const skipped = located.filter((item) => item.example.skipReason !== undefined);
  const bySkill = new Map<string, Located[]>();
  for (const item of compiled) bySkill.set(item.skill, [...(bySkill.get(item.skill) ?? []), item]);

  const errors: string[] = [...problems];
  const preludes = loadPreludes();
  for (const [skill, examples] of bySkill) {
    const dir = writeProject(skill, examples, preludes[skill] ?? {});
    const run = spawnSync(TSC, ["-p", join(dir, "tsconfig.json"), "--pretty", "false"], { encoding: "utf8", cwd: dir });
    if (run.error !== undefined) {
      console.error(`check:examples: could not run tsc: ${run.error.message}`);
      return 2;
    }
    const byModule = new Map(examples.map((item) => [item.moduleName, item]));
    const diagnostics = parseDiagnostics(`${run.stdout}${run.stderr}`);
    for (const diagnostic of diagnostics) {
      const name = diagnostic.file.split(/[/\\]/).pop() ?? diagnostic.file;
      const item = byModule.get(name);
      const where =
        item === undefined
          ? diagnostic.file
          : `${skill}/${item.source}:${sourceLine(item.example, diagnostic.line)}:${diagnostic.column}`;
      errors.push(`${where} ${diagnostic.code} ${diagnostic.message}`);
    }
    if (diagnostics.length === 0 && run.status !== 0) errors.push(`${skill}: tsc exited ${run.status}: ${`${run.stdout}${run.stderr}`.trim()}`);
  }

  for (const error of errors) console.log(error);
  if (listSkipped) {
    for (const item of skipped) console.log(`skipped ${item.skill}/${item.source}:${item.example.fenceLine} (${item.example.skipReason})`);
  }
  console.log(
    `check:examples: ${compiled.length} examples compiled, ${skipped.length} marked not compiled, ${errors.length === 0 ? "no errors" : `${errors.length} error(s)`}`,
  );
  return errors.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
