// Skills lint (M0 implementation plan, WP4):
// - SKILL.md frontmatter: `name` equals the folder name, `description` present
//   and at most 1024 characters, `license` present;
// - the SKILL.md body (after the frontmatter) at most 24000 bytes: Antigravity
//   loads only that much (agy 1.5.17, `agy plugin validate`);
// - no client-specific tool prefixes;
// - every relative markdown link inside skills/ resolves and stays inside skills/;
// - no executable files inside skills;
// - no file named like a client instruction file anywhere in the repository,
//   except the repository's own CLAUDE.md and AGENTS.md.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { isInside, listRepoFiles, walkFiles } from "../files.ts";
import { isJsonObject } from "../json.ts";
import { PLUGIN_DIR } from "../paths.ts";
import { result } from "./types.ts";
import type { CheckContext, CheckResult } from "./types.ts";

export const SKILLS_DIR = `${PLUGIN_DIR}/skills`;
export const MAX_DESCRIPTION_LENGTH = 1024;
/** Antigravity loads only the first 24000 bytes of a SKILL.md body (agy 1.5.17); move detail to references/. */
export const MAX_BODY_BYTES = 24000;
/** Tool-name prefixes that tie a skill to one client. */
export const FORBIDDEN_TOOL_PREFIXES = ["mcp__", "shapediver_shapediver-local_"];
/** File names clients load as instructions (compared case-insensitively). */
export const INSTRUCTION_FILE_NAMES = ["claude.md", "agents.md", "gemini.md"];
/** The only allowed instruction files: the repository's own, at the root, in this exact case. */
export const ALLOWED_INSTRUCTION_FILES = ["CLAUDE.md", "AGENTS.md"];

export async function checkSkills(context: CheckContext): Promise<CheckResult> {
  const out = result("skills lint");
  const skillsRoot = join(context.root, SKILLS_DIR);

  for (const file of listRepoFiles(context.root)) {
    if (INSTRUCTION_FILE_NAMES.includes(basename(file).toLowerCase()) && !ALLOWED_INSTRUCTION_FILES.includes(file)) {
      out.errors.push(`${file}: named like a client instruction file; rename it (for example client-claude.md)`);
    }
  }

  if (!existsSync(skillsRoot)) {
    out.notes.push(`${SKILLS_DIR}: missing, nothing to lint`);
    return out;
  }
  const skillDirs = readdirSync(skillsRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith("."));
  if (skillDirs.length === 0) out.notes.push(`${SKILLS_DIR}: no skills yet`);

  for (const dir of skillDirs) lintFrontmatter(skillsRoot, dir.name, out.errors);

  for (const file of walkFiles(skillsRoot, new Set())) {
    const full = join(skillsRoot, file);
    const shown = `${SKILLS_DIR}/${file}`;
    const stat = statSync(full, { throwIfNoEntry: false });
    if (stat === undefined) continue;
    if (process.platform !== "win32" && (stat.mode & 0o111) !== 0) out.errors.push(`${shown}: executable file inside skills`);
    const buffer = readFileSync(full);
    if (buffer.includes(0)) continue;
    const text = buffer.toString("utf8");
    lintToolPrefixes(shown, text, out.errors);
    if (file.toLowerCase().endsWith(".md")) lintLinks(shown, full, text, skillsRoot, out.errors);
  }
  return out;
}

function lintFrontmatter(skillsRoot: string, folder: string, errors: string[]): void {
  const shown = `${SKILLS_DIR}/${folder}/SKILL.md`;
  const file = join(skillsRoot, folder, "SKILL.md");
  if (!existsSync(file)) {
    errors.push(`${shown}: missing`);
    return;
  }
  const text = readFileSync(file, "utf8");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (match === null) {
    errors.push(`${shown}: missing YAML frontmatter`);
    return;
  }
  const bodyBytes = Buffer.byteLength(text.slice(match[0].length).trim());
  if (bodyBytes > MAX_BODY_BYTES) {
    errors.push(`${shown}: body is ${bodyBytes} bytes; at most ${MAX_BODY_BYTES} (Antigravity loads no more); move detail to references/`);
  }
  let frontmatter: unknown;
  try {
    frontmatter = parseYaml(match[1] ?? "");
  } catch (error) {
    errors.push(`${shown}: frontmatter is not valid YAML: ${String(error)}`);
    return;
  }
  if (!isJsonObject(frontmatter)) {
    errors.push(`${shown}: frontmatter must be a mapping`);
    return;
  }
  if (frontmatter.name !== folder) {
    errors.push(`${shown}: frontmatter name ${JSON.stringify(frontmatter.name ?? null)} must equal the folder name "${folder}"`);
  }
  const description = frontmatter.description;
  if (typeof description !== "string" || description.trim() === "") {
    errors.push(`${shown}: frontmatter description missing`);
  } else if (description.length > MAX_DESCRIPTION_LENGTH) {
    errors.push(`${shown}: description has ${description.length} characters; at most ${MAX_DESCRIPTION_LENGTH}`);
  }
  if (typeof frontmatter.license !== "string" || frontmatter.license.trim() === "") {
    errors.push(`${shown}: frontmatter license missing`);
  }
}

function lintToolPrefixes(shown: string, text: string, errors: string[]): void {
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    for (const prefix of FORBIDDEN_TOOL_PREFIXES) {
      if (line.includes(prefix)) errors.push(`${shown}:${index + 1}: client-specific tool prefix "${prefix}"; refer to tools by function`);
    }
  }
}

/** Inline links `[text](target)` and reference definitions `[id]: target`, outside code. */
export function markdownLinkTargets(text: string): string[] {
  const withoutCode = text.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/`[^`\n]*`/g, "");
  const targets: string[] = [];
  for (const match of withoutCode.matchAll(/!?\[[^\]\n]*\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+["'(][^)\n]*)?\)/g)) {
    targets.push((match[1] ?? "").replace(/^<|>$/g, ""));
  }
  for (const match of withoutCode.matchAll(/^\s{0,3}\[[^\]\n]+\]:\s*(<[^>\n]*>|\S+)/gm)) {
    targets.push((match[1] ?? "").replace(/^<|>$/g, ""));
  }
  return targets;
}

function lintLinks(shown: string, file: string, text: string, skillsRoot: string, errors: string[]): void {
  for (const target of markdownLinkTargets(text)) {
    if (target === "" || target.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) continue;
    const path = target.replace(/[#?].*$/, "");
    let decoded: string;
    try {
      decoded = decodeURI(path);
    } catch {
      decoded = path;
    }
    if (decoded.startsWith("/")) {
      errors.push(`${shown}: link "${target}" must be relative`);
      continue;
    }
    const resolved = resolve(dirname(file), decoded);
    if (!isInside(resolve(skillsRoot), resolved)) {
      errors.push(`${shown}: link "${target}" leaves skills/`);
    } else if (!existsSync(resolved)) {
      errors.push(`${shown}: link "${target}" does not resolve`);
    }
  }
}
