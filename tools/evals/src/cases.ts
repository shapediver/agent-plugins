// Routing cases shared by every client runner.
//
// Two sources feed the same model:
//   - evals/routing/cases.json: [{ query, expected_skill: string | null, kind }]
//     (act/build pairs on one topic, and requests that must not trigger any
//     ShapeDiver skill: expected_skill null);
//   - evals/<skill>/eval_queries.json: [{ query, should_trigger }] per skill
//     (agentskills.io format).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { followsRoute, ROUTER, routeFor } from "./routing-rules.ts";

/** What a correct run looks like. */
export type Expectation =
  // This skill was used, along its route only (see routing-rules.ts). `alsoAccept`: a query that
  // reads two ways also passes along the route of one of these skills (eval_queries `also_accept`).
  | { type: "skill"; skill: string; handoff?: boolean; alsoAccept?: string[] }
  | { type: "none" } // no skill of the plugin was used
  | { type: "not"; skill: string }; // this skill was not used

export interface RoutingCase {
  /** Stable id, also the case name in client tooling. Lowercase, digits and dashes. */
  id: string;
  query: string;
  expect: Expectation;
  source: "routing" | "queries";
  /** `kind` from evals/routing/cases.json (for example act, build, none). */
  kind?: string;
  /** Group used for per-skill accuracy: the expected skill, the owning skill, or "(none)". */
  group: string;
}

export const NONE_GROUP = "(none)";

/** Reads JSON, tolerating a UTF-8 byte order mark (the imported eval files carry one). */
export function readJsonFile(file: string): unknown {
  let text = readFileSync(file, "utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return JSON.parse(text);
}

export function slug(text: string, words = 6): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(" ")
      .filter((word) => word !== "")
      .slice(0, words)
      .join("-") || "case"
  );
}

function pad(index: number): string {
  return String(index + 1).padStart(3, "0");
}

/** Converts entries of evals/routing/cases.json. Throws on malformed entries. */
export function routingCases(entries: unknown, file = "routing cases"): RoutingCase[] {
  if (!Array.isArray(entries)) throw new Error(`${file}: expected an array`);
  return entries.map((entry: unknown, index) => {
    if (typeof entry !== "object" || entry === null) throw new Error(`${file}[${index}]: expected an object`);
    const { query, expected_skill: expected, kind } = entry as Record<string, unknown>;
    if (typeof query !== "string" || query.trim() === "") throw new Error(`${file}[${index}]: query must be a non-empty string`);
    if (expected !== null && typeof expected !== "string") {
      throw new Error(`${file}[${index}]: expected_skill must be a string or null`);
    }
    if (kind !== undefined && typeof kind !== "string") throw new Error(`${file}[${index}]: kind must be a string`);
    const routingCase: RoutingCase = {
      id: `routing-${pad(index)}-${slug(query)}`,
      query,
      expect: expected === null ? { type: "none" } : { type: "skill", skill: expected },
      source: "routing",
      group: expected ?? NONE_GROUP,
    };
    if (kind !== undefined) routingCase.kind = kind;
    return routingCase;
  });
}

/** Converts one skill's eval_queries.json. */
export function queryCases(skill: string, entries: unknown, file = `${skill}/eval_queries.json`): RoutingCase[] {
  if (!Array.isArray(entries)) throw new Error(`${file}: expected an array`);
  return entries.map((entry: unknown, index) => {
    if (typeof entry !== "object" || entry === null) throw new Error(`${file}[${index}]: expected an object`);
    const { query, should_trigger: trigger } = entry as Record<string, unknown>;
    if (typeof query !== "string" || query.trim() === "") throw new Error(`${file}[${index}]: query must be a non-empty string`);
    if (typeof trigger !== "boolean") throw new Error(`${file}[${index}]: should_trigger must be a boolean`);
    const alsoAccept = (entry as Record<string, unknown>).also_accept;
    if (alsoAccept !== undefined) {
      if (!trigger) throw new Error(`${file}[${index}]: also_accept needs should_trigger true`);
      if (!Array.isArray(alsoAccept) || alsoAccept.length === 0 || !alsoAccept.every((name) => typeof name === "string" && name !== "" && name !== skill)) {
        throw new Error(`${file}[${index}]: also_accept must be a non-empty list of other skill names`);
      }
    }
    // Router queries are unclear requests: the router may hand over to one other route.
    const expect: Expectation = !trigger
      ? { type: "not", skill }
      : skill === ROUTER
        ? { type: "skill", skill, handoff: true }
        : { type: "skill", skill };
    if (expect.type === "skill" && alsoAccept !== undefined) expect.alsoAccept = [...(alsoAccept as string[])];
    return {
      id: `${skill}-${pad(index)}-${trigger ? "yes" : "no"}`,
      query,
      expect,
      source: "queries",
      group: skill,
    };
  });
}

export type CaseSource = "all" | "routing" | "queries";

export interface LoadOptions {
  /** Repository root. */
  root: string;
  /** Routing cases file; default evals/routing/cases.json below root. */
  routingFile?: string;
  source?: CaseSource;
  /** Warnings (missing files) go here. */
  warn?: (message: string) => void;
}

/** Loads routing cases and every skill's eval_queries.json below evals/. */
export function loadCases(options: LoadOptions): RoutingCase[] {
  const source = options.source ?? "all";
  const warn = options.warn ?? (() => {});
  const cases: RoutingCase[] = [];
  if (source !== "queries") {
    const file = options.routingFile ?? join(options.root, "evals", "routing", "cases.json");
    if (existsSync(file)) cases.push(...routingCases(readJsonFile(file), file));
    else warn(`no routing cases at ${file}; skipped`);
  }
  if (source !== "routing") {
    const evalsDir = join(options.root, "evals");
    for (const entry of readdirSync(evalsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = join(evalsDir, entry.name, "eval_queries.json");
      if (entry.isDirectory() && existsSync(file)) cases.push(...queryCases(entry.name, readJsonFile(file), file));
    }
  }
  const seen = new Set<string>();
  for (const routingCase of cases) {
    if (seen.has(routingCase.id)) throw new Error(`duplicate case id ${routingCase.id}`);
    seen.add(routingCase.id);
  }
  return cases;
}

/**
 * Keeps cases whose id matches `pattern`: a glob with `*` when it contains one,
 * otherwise a substring. Undefined keeps everything.
 */
export function filterCases(cases: readonly RoutingCase[], pattern?: string, limit?: number): RoutingCase[] {
  let kept = [...cases];
  if (pattern !== undefined && pattern !== "") {
    if (pattern.includes("*")) {
      const escaped = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
      const regex = new RegExp(`^${escaped.join(".*")}$`);
      kept = kept.filter((routingCase) => regex.test(routingCase.id));
    } else {
      kept = kept.filter((routingCase) => routingCase.id.includes(pattern));
    }
  }
  return limit === undefined ? kept : kept.slice(0, limit);
}

/** Names of the skills shipped in the plugin (directories below skills/). */
export function pluginSkills(pluginDir: string): string[] {
  const dir = join(pluginDir, "skills");
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, "SKILL.md")))
    .map((entry) => entry.name)
    .sort();
}

/** The account tools a run called, and which act skill each tool belongs to (`toolSkills`). */
export interface AccountCalls {
  /** Tool names as the server lists them (`list_models`), in call order. */
  calls: readonly string[];
  toolSkill: ReadonlyMap<string, string>;
}

/**
 * Whether a run reached `skill` by its tools instead of opening it (M1 plan, D25): it called a tool
 * of that skill, and every plugin skill it did open is on that skill's route (the router may load).
 */
export function usedSkillTools(skill: string, used: readonly string[], known: readonly string[], account: AccountCalls): boolean {
  if (!account.calls.some((tool) => account.toolSkill.get(tool) === skill)) return false;
  const allowed = routeFor(skill).allowed;
  return used.filter((name) => known.includes(name)).every((name) => allowed.includes(name));
}

/**
 * Whether a run that used `used` (skill names, in load order) meets the expectation. With
 * `account`, a request whose accepted skill is an act skill also passes when the run called that
 * skill's tools without opening it (D25); runners that cannot see tool calls leave it out.
 */
export function isCorrect(expect: Expectation, used: readonly string[], known: readonly string[], account?: AccountCalls): boolean {
  switch (expect.type) {
    case "skill":
      return [expect.skill, ...(expect.alsoAccept ?? [])].some(
        (skill) => followsRoute(skill, used, known, expect.handoff === true) || (account !== undefined && usedSkillTools(skill, used, known, account)),
      );
    case "not":
      return !used.includes(expect.skill);
    case "none":
      return !used.some((skill) => known.includes(skill));
  }
}

export function describeExpectation(expect: Expectation): string {
  switch (expect.type) {
    case "skill":
      return expect.alsoAccept === undefined ? `routes to ${expect.skill}` : `routes to ${[expect.skill, ...expect.alsoAccept].join(" or ")}`;
    case "not":
      return `does not use ${expect.skill}`;
    case "none":
      return "uses no ShapeDiver skill";
  }
}
