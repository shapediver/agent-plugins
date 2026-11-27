import assert from "node:assert/strict";
import { test } from "node:test";
import { declaredNames, extractExamples, moduleSource, parseDiagnostics, preludeLine, sourceLine } from "../src/extract.ts";

const MARKDOWN = [
  "# Title", // 1
  "", // 2
  "```ts", // 3
  "const a = 1;", // 4
  "```", // 5
  "", // 6
  "<!-- example: not compiled (fragment) -->", // 7
  "```tsx", // 8
  "<div>{...}</div>", // 9
  "```", // 10
  "", // 11
  "```bash", // 12
  "echo hi", // 13
  "```", // 14
  "  ```typescript", // 15
  "  const b = 2;", // 16
  "  ```", // 17
].join("\n");

test("extracts ts, tsx and typescript fences with their fence line", () => {
  const { examples, problems } = extractExamples(MARKDOWN);
  assert.deepEqual(problems, []);
  assert.deepEqual(
    examples.map((example) => [example.fenceLine, example.kind, example.code, example.skipReason]),
    [
      [3, "ts", "const a = 1;", undefined],
      [8, "tsx", "<div>{...}</div>", "fragment"],
      [15, "ts", "const b = 2;", undefined],
    ],
  );
});

test("a skip marker that is not directly above a TypeScript fence is a problem", () => {
  const { problems } = extractExamples("<!-- example: not compiled (x) -->\n\n```ts\nconst a = 1;\n```\n");
  assert.equal(problems.length, 1);
  assert.equal(problems[0]?.line, 1);
  const bash = extractExamples("<!-- example: not compiled (x) -->\n```bash\necho\n```\n");
  assert.equal(bash.problems.length, 1);
});

test("an unclosed fence is a problem", () => {
  const { problems } = extractExamples("```ts\nconst a = 1;\n");
  assert.deepEqual(problems, [{ line: 1, message: "code fence is never closed" }]);
});

test("declaredNames finds imports, aliases and declarations", () => {
  const names = declaredNames(
    'import { a, b as c, type D } from "x";\nimport * as NS from "y";\nimport E from "z";\nconst f = 1; function g() {} class H {} interface I {} type J = 1;',
  );
  for (const name of ["a", "c", "D", "NS", "E", "f", "g", "H", "I", "J"]) assert.ok(names.has(name), name);
  assert.ok(!names.has("b"));
});

test("preludeLine imports only names the example uses and does not declare", () => {
  const preludes = { "@pkg/one": ["useMe", "declared", "unused"], "@pkg/two": ["Other"] };
  assert.equal(preludeLine("const declared = useMe(Other);", preludes), 'import { useMe } from "@pkg/one"; import { Other } from "@pkg/two";');
  assert.equal(preludeLine("const x = 1;", preludes), "");
});

test("moduleSource keeps the example on the line after the prelude", () => {
  const source = moduleSource({ fenceLine: 10, kind: "ts", code: "useMe();\nconst y = 2;" }, { "@pkg": ["useMe"] });
  const lines = source.split("\n");
  assert.equal(lines[0], 'import { useMe } from "@pkg";');
  assert.equal(lines[1], "useMe();");
  assert.ok(source.endsWith("export {};\n"));
});

test("parseDiagnostics reads tsc --pretty false output, including continuation lines", () => {
  const output = [
    "a/b.ts(3,5): error TS2339: Property 'x' does not exist on type 'Y'.",
    "  Did you mean 'z'?",
    "c.tsx(1,1): error TS2307: Cannot find module 'm'.",
    "Found 2 errors.",
  ].join("\n");
  const diagnostics = parseDiagnostics(output);
  assert.equal(diagnostics.length, 2);
  assert.deepEqual(diagnostics[0], { file: "a/b.ts", line: 3, column: 5, code: "TS2339", message: "Property 'x' does not exist on type 'Y'.\nDid you mean 'z'?" });
  assert.equal(diagnostics[1]?.code, "TS2307");
});

const GIVEN = [
  "Text", // 1
  "<!-- example: given", // 2
  "declare const settings: Settings;", // 3
  "declare function helper(): void;", // 4
  "-->", // 5
  "```ts", // 6
  "helper();", // 7
  "use(settings);", // 8
  "```", // 9
].join("\n");

test("a given comment directly above a fence is compiled after the example", () => {
  const { examples, problems } = extractExamples(GIVEN);
  assert.deepEqual(problems, []);
  const example = examples[0];
  assert.ok(example !== undefined);
  assert.equal(example.given, "declare const settings: Settings;\ndeclare function helper(): void;");
  assert.equal(example.givenLine, 3);
  const lines = moduleSource(example, { "@pkg": ["Settings", "use"] }).split("\n");
  assert.equal(lines[0], 'import { Settings, use } from "@pkg";');
  assert.deepEqual(lines.slice(1, 5), ["helper();", "use(settings);", "declare const settings: Settings;", "declare function helper(): void;"]);
});

test("sourceLine maps module lines back to the example and its given lines", () => {
  const example = extractExamples(GIVEN).examples[0];
  assert.ok(example !== undefined);
  assert.equal(sourceLine(example, 1), 6); // prelude import: the fence line
  assert.equal(sourceLine(example, 2), 7);
  assert.equal(sourceLine(example, 3), 8);
  assert.equal(sourceLine(example, 4), 3); // first given declaration
  assert.equal(sourceLine(example, 5), 4);
});

test("a given comment that does not end directly above a TypeScript fence is a problem", () => {
  const { problems } = extractExamples("<!-- example: given\ndeclare const a: number;\n-->\n\n```ts\na;\n```\n");
  assert.equal(problems.length, 1);
  assert.equal(problems[0]?.line, 1);
});
