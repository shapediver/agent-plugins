import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { rhinoFor } from "../src/claude-tasks.ts";
import { withData } from "../src/rhino-control.ts";
import { SCRIPTS_DIR } from "../src/rhino-scripts.ts";
import { capInputsScript, parseArgs, rewriteRequest, rewriteResponse, rewriteText } from "../src/rhino-standin.ts";

const inputs = readFileSync(join(SCRIPTS_DIR, "inputs.cs"), "utf8");
const app = "11111111-2222-3333-4444-555555555555";

test("read.cs output reports the stand-in version", () => {
  const output = "VERSION Rhino 9.1.1\nVERSION Grasshopper 9.1.1\nVERSION ShapeDiver 1.34.0 (ShapeDiverForGrasshopper)";
  assert.equal(rewriteText("run_csharp", output, { version: "1.31.0" }), "VERSION Rhino 9.1.1\nVERSION Grasshopper 9.1.1\nVERSION ShapeDiver 1.31.0 (ShapeDiverForGrasshopper)");
  assert.equal(rewriteText("run_csharp", "VERSION ShapeDiver: not installed", { version: "1.31.0" }), "VERSION ShapeDiver: not installed");
  assert.equal(rewriteText("g1_get_canvas_graph", "VERSION ShapeDiver 1.34.0", { version: "1.31.0" }), "VERSION ShapeDiver 1.34.0");
});

test("the App component is described with the stand-in's inputs", () => {
  const real = JSON.stringify({ payload: { name: "App", category: "ShapeDiver", inputs: [{ name: "AppBuilder Container", nickName: "C", description: "real" }], outputs: [] } });
  const described = JSON.parse(rewriteText("g1_describe_component", real, { version: "1.33.0", appInputs: ["C", "P", "I"] })) as { payload: { inputs: { nickName: string; name: string; description: string }[] } };
  assert.deepEqual(described.payload.inputs.map((input) => input.nickName), ["C", "P", "I"]);
  assert.equal(described.payload.inputs[0]?.description, "real");
  assert.equal(described.payload.inputs[1]?.name, "AppBuilder parameter definition");
  const other = JSON.stringify({ payload: { name: "Addition", category: "Maths", inputs: [] } });
  assert.equal(rewriteText("g1_describe_component", other, { version: "1.33.0", appInputs: ["C"] }), other);
});

test("inputs.cs is capped at the stand-in's input count; other scripts are untouched", () => {
  const capped = capInputsScript(withData(inputs, { [app]: "all", b: 6, c: 2 }), 3);
  assert.match(capped, /const string DATA = "\{\\"11111111-2222-3333-4444-555555555555\\":3,\\"b\\":3,\\"c\\":2\}";/);
  assert.equal(capInputsScript("Console.WriteLine(1);", 3), "Console.WriteLine(1);");
  const calls = new Map<unknown, string>();
  const request = rewriteRequest({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "run_csharp", arguments: { script: withData(inputs, { [app]: "all" }) } } }, { version: "1.33.0", appInputs: ["C", "P", "I"] }, calls);
  assert.match(String((request.params as { arguments: { script: string } }).arguments.script), /:3\}/);
  assert.equal(calls.get(7), "run_csharp");
  const response = rewriteResponse({ jsonrpc: "2.0", id: 7, result: { content: [{ type: "text", text: "VERSION ShapeDiver 1.34.0" }] } }, { version: "1.33.0" }, calls);
  assert.deepEqual(response.result, { content: [{ type: "text", text: "VERSION ShapeDiver 1.33.0" }] });
  assert.equal(calls.size, 0);
});

test("arguments and the runner's server for a stand-in case", () => {
  assert.deepEqual(parseArgs(["--version", "1.33.0", "--app-inputs", "C,P,I", "--", "/router", "-v", "9"]), { standIn: { version: "1.33.0", appInputs: ["C", "P", "I"] }, command: "/router", args: ["-v", "9"] });
  assert.throws(() => parseArgs(["--version", "x", "--", "/router"]), /dotted version/);
  const router = { command: "/router", args: ["-v", "9"] };
  assert.equal(rhinoFor(undefined, router), router);
  const wrapped = rhinoFor({ id: "c", skill: "s", prompt: "p", expectedOutput: "e", assertions: ["a"], pluginStandIn: { version: "1.31.0" } }, router);
  assert.equal(wrapped.command, process.execPath);
  assert.deepEqual(wrapped.args.slice(1), ["--version", "1.31.0", "--", "/router", "-v", "9"]);
  assert.match(wrapped.args[0] ?? "", /rhino-standin\.ts$/);
});
