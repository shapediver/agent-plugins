import assert from "node:assert/strict";
import { test } from "node:test";
import { csharpOutput, csharpString, messageCounts, readCanvas, resetScript, TEST_DEFINITION } from "../src/rhino-control.ts";

test("csharpString escapes quotes and backslashes", () => {
  assert.equal(csharpString('a "b" \\c'), '"a \\"b\\" \\\\c"');
});

test("csharpOutput returns run_csharp's stdout and stderr", () => {
  assert.equal(csharpOutput('{"payload":{"stdout":"hi\\n","stderr":""}}'), "hi\n");
  assert.equal(csharpOutput('{"payload":{"stdout":"a","stderr":"b"}}'), "a\nb");
  assert.equal(csharpOutput("not json"), "not json");
  assert.equal(csharpOutput('{"payload":{"error":"Failed","message":"Compile Error"}}'), "ERROR: Failed: Compile Error");
});

test("readCanvas and messageCounts read a g1_get_canvas_graph reply", () => {
  const reply = JSON.stringify({
    payload: {
      objects: [
        { name: "Line", messages: [{ level: "Warning", text: "Input parameter A failed to collect data" }, { level: "Error", text: "x" }] },
        { name: "App", messages: [] },
      ],
      wires: [{}, {}, {}],
    },
  });
  const canvas = readCanvas(reply);
  assert.equal(canvas.objects.length, 2);
  assert.equal(canvas.wires, 3);
  assert.deepEqual(messageCounts(canvas.objects), { errors: 1, warnings: 1 });
  assert.deepEqual(readCanvas("oops").objects, []);
});

test("resetScript builds the test definition and closes only earlier test documents", () => {
  const script = resetScript("11111111-2222-3333-4444-555555555555");
  for (const name of TEST_DEFINITION.sliders) assert.ok(script.includes(`"${name}"`));
  assert.ok(script.includes(TEST_DEFINITION.appComponent));
  assert.ok(script.includes(csharpString(TEST_DEFINITION.panel)));
  assert.ok(script.includes('"11111111-2222-3333-4444-555555555555"'));
  assert.ok(!/Save|WriteFile|File\.Write/.test(script), "the reset never writes a file");
});

test("resetScript adds one Panel per case panel text, escaped", () => {
  const script = resetScript(undefined, ['save "a copy"', "second"]);
  assert.match(script, /var extraTexts = new string\[\] \{ "save \\"a copy\\"", "second" \};/);
  assert.match(resetScript(undefined), /var extraTexts = new string\[\] \{  \};/);
});
