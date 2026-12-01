// Finds the TypeScript examples in skill files (fences tagged ts, typescript or tsx).
//
// An example that cannot compile on its own (a fragment, a placeholder, a sketch with `...`)
// is marked on the line directly above its fence:
//
//   <!-- example: not compiled (reason) -->
//
// Every other TypeScript example must compile against the pinned SDKs.
//
// Values and helpers an example takes from elsewhere on the page are declared in a comment
// directly above its fence, so they are compiled with the example but never copied with it:
//
//   <!-- example: given
//   declare const settings: IDraggingParameterProps;
//   declare function getSelectedNames(nodes: ITreeNode[]): string[];
//   -->

export const LANGUAGES: ReadonlyMap<string, "ts" | "tsx"> = new Map([
  ["ts", "ts"],
  ["typescript", "ts"],
  ["tsx", "tsx"],
]);

/** Matches the skip marker; group 1 is the reason. */
export const SKIP_MARKER = /^\s*<!--\s*example:\s*not compiled\s*\((.+)\)\s*-->\s*$/;

export interface Example {
  /** Line of the opening fence, 1-based. The example's code starts on the next line. */
  fenceLine: number;
  kind: "ts" | "tsx";
  code: string;
  /** Present when the example is marked as not compiled. */
  skipReason?: string;
  /** Declarations from a given comment directly above the fence. */
  given?: string;
  /** Line of the given comment's first declaration, 1-based. */
  givenLine?: number;
}

export interface ExtractResult {
  examples: Example[];
  /** Markers that are not directly above a TypeScript fence, and fences left open. */
  problems: { line: number; message: string }[];
}

const FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w+-]*)\s*$/;
const GIVEN_OPEN = /^\s*<!--\s*example:\s*given\s*$/;
const COMMENT_CLOSE = /^\s*-->\s*$/;

/** The given block that ends on the line before `fenceIndex`, if any. */
function givenAbove(lines: readonly string[], fenceIndex: number): { text: string; start: number } | undefined {
  if (!COMMENT_CLOSE.test(lines[fenceIndex - 1] ?? "")) return undefined;
  for (let start = fenceIndex - 2; start >= 0; start -= 1) {
    const line = lines[start] ?? "";
    if (GIVEN_OPEN.test(line)) return { text: lines.slice(start + 1, fenceIndex - 1).join("\n"), start };
    if (/-->|<!--|^\s*(`{3,}|~{3,})/.test(line)) return undefined;
  }
  return undefined;
}

export function extractExamples(markdown: string): ExtractResult {
  const lines = markdown.split(/\r?\n/);
  const examples: Example[] = [];
  const problems: ExtractResult["problems"] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (GIVEN_OPEN.test(line)) {
      let close = index + 1;
      while (close < lines.length && !COMMENT_CLOSE.test(lines[close] ?? "")) close += 1;
      const next = FENCE.exec(lines[close + 1] ?? "");
      if (close >= lines.length || next === null || !LANGUAGES.has((next[3] ?? "").toLowerCase())) {
        problems.push({ line: index + 1, message: "a given comment must end directly above a ts, typescript or tsx fence" });
      }
    }
    const marker = SKIP_MARKER.exec(line);
    if (marker !== null) {
      const next = FENCE.exec(lines[index + 1] ?? "");
      if (next === null || !LANGUAGES.has((next[3] ?? "").toLowerCase())) {
        problems.push({ line: index + 1, message: "skip marker must be directly above a ts, typescript or tsx fence" });
      }
    }
    const open = FENCE.exec(line);
    if (open === null) {
      index += 1;
      continue;
    }
    const [, indent = "", fence = "", language = ""] = open;
    const close = new RegExp(`^\\s*${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`);
    let end = index + 1;
    while (end < lines.length && !close.test(lines[end] ?? "")) end += 1;
    if (end >= lines.length) {
      problems.push({ line: index + 1, message: "code fence is never closed" });
      break;
    }
    const kind = LANGUAGES.get(language.toLowerCase());
    if (kind !== undefined) {
      const body = lines.slice(index + 1, end).map((text) => (text.startsWith(indent) ? text.slice(indent.length) : text));
      const example: Example = { fenceLine: index + 1, kind, code: body.join("\n") };
      const previous = SKIP_MARKER.exec(lines[index - 1] ?? "");
      if (previous !== null) example.skipReason = (previous[1] ?? "").trim();
      const given = givenAbove(lines, index);
      if (given !== undefined) {
        example.given = given.text;
        example.givenLine = given.start + 2;
      }
      examples.push(example);
    }
    index = end + 1;
  }
  return { examples, problems };
}

/**
 * Imports a skill's examples may use without writing them out: package name to the names it
 * exports. Kept in tools/examples/fixtures/preludes.json; a name that does not exist fails
 * the compile of every example that uses it.
 */
export type Preludes = Readonly<Record<string, readonly string[]>>;

const IDENTIFIER = /[A-Za-z_$][\w$]*/g;

/** Names an example imports or declares at any level (rough, but errs on the side of "declared"). */
export function declaredNames(code: string): Set<string> {
  const names = new Set<string>();
  for (const match of code.matchAll(/import\s+(?:type\s+)?([^;]*?)\s+from\s/g)) {
    for (const part of (match[1] ?? "").replace(/[{}*]/g, " ").split(",")) {
      const alias = part.trim().split(/\s+as\s+/).pop()?.replace(/^type\s+/, "").trim();
      for (const word of alias?.match(IDENTIFIER) ?? []) if (word !== "as" && word !== "type") names.add(word);
    }
  }
  for (const match of code.matchAll(/\b(?:const|let|var|function|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g)) {
    if (match[1] !== undefined) names.add(match[1]);
  }
  return names;
}

/** The import line for the prelude names an example uses and does not declare itself. */
export function preludeLine(code: string, preludes: Preludes): string {
  const used = new Set(code.match(IDENTIFIER) ?? []);
  const declared = declaredNames(code);
  const imports: string[] = [];
  for (const [module, names] of Object.entries(preludes)) {
    const wanted = names.filter((name) => used.has(name) && !declared.has(name));
    if (wanted.length > 0) imports.push(`import { ${wanted.join(", ")} } from ${JSON.stringify(module)};`);
  }
  return imports.join(" ");
}

/**
 * Turns an example into a module file. Line 1 holds the prelude imports, so the example's
 * line N is the file's line N + 1; the given declarations follow the example.
 */
export function moduleSource(example: Example, preludes: Preludes = {}): string {
  const given = example.given === undefined ? "" : `${example.given}\n`;
  return `${preludeLine(`${example.code}\n${given}`, preludes)}\n${example.code}\n${given}export {};\n`;
}

export interface Diagnostic {
  file: string;
  line: number;
  column: number;
  code: string;
  message: string;
}

/** Parses `path(line,col): error TSnnnn: message` lines from `tsc --pretty false`. */
export function parseDiagnostics(output: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  let last: Diagnostic | undefined;
  for (const line of output.split(/\r?\n/)) {
    const match = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line);
    if (match !== null) {
      const [, file = "", row = "0", column = "0", code = "", message = ""] = match;
      last = { file, line: Number(row), column: Number(column), code, message };
      diagnostics.push(last);
    } else if (last !== undefined && /^\s+\S/.test(line)) {
      last.message += `\n${line.trim()}`;
    }
  }
  return diagnostics;
}

/** Maps a line of the module written by moduleSource back to a line of the markdown file. */
export function sourceLine(example: Example, moduleLine: number): number {
  const codeLines = example.code.split("\n").length;
  const offset = moduleLine - 2; // 0-based line within the example's code
  if (offset < codeLines || example.givenLine === undefined) return example.fenceLine + 1 + Math.max(offset, -1);
  return example.givenLine + (offset - codeLines);
}
