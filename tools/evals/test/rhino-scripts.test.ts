import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { compareVersions, linesWith, newestPackage, packageLineScripts, packagesDir, SCRIPTS_DIR, stateScript, undoCount, undoScript, withData } from "../src/rhino-scripts.ts";

test("withData replaces only the DATA line with a C# string literal of the JSON", () => {
  const script = readFileSync(join(SCRIPTS_DIR, "values.cs"), "utf8");
  const changed = withData(script, { "0f0e": 'say "hi"' });
  assert.match(changed, /^const string DATA = "\{\\"0f0e\\":\\"say \\\\\\"hi\\\\\\"\\"\}";$/m);
  assert.equal(changed.replace(/^const string DATA = .*;$/m, ""), script.replace(/^const string DATA = .*;$/m, ""));
  assert.throws(() => withData("Console.WriteLine(1);", {}), /no DATA line/);
});

test("every library script has exactly one DATA line, except read-only ones with a default", () => {
  for (const name of ["inputs.cs", "values.cs", "props.cs", "read.cs"]) {
    const script = readFileSync(join(SCRIPTS_DIR, name), "utf8");
    assert.equal(script.match(/^const string DATA = ".*";$/gm)?.length, 1, name);
  }
});

test("output helpers read prefixed lines and undo counts", () => {
  assert.deepEqual(linesWith("VERSION a\nAPP b\nVERSION c", "VERSION "), ["VERSION a", "VERSION c"]);
  assert.equal(undoCount("UNDO 3 ShapeDiver values"), 3);
  assert.throws(() => undoCount("nothing"), /no undo count/);
  assert.match(undoScript(true), /PerformUndo/);
  assert.doesNotMatch(undoScript(false), /PerformUndo/);
  assert.match(stateScript(["a", "b"]), /new\[\] \{ "a", "b" \}/);
});

test("package folders: newest version and the folder per platform", () => {
  assert.equal(newestPackage(["1.9.0", "1.34.0", "manifest.txt", "1.33.2"]), "1.34.0");
  assert.equal(newestPackage(["manifest.txt"]), undefined);
  assert.equal(compareVersions("1.34.0", "1.34"), 0);
  assert.ok(compareVersions("1.10", "1.9") > 0);
  assert.match(packagesDir("9", "darwin"), /Library\/Application Support\/McNeel\/Rhinoceros\/packages\/9\.0\/ShapeDiver$/);
  assert.equal(packagesDir("8", "win32", { APPDATA: "C:\\Users\\u\\AppData\\Roaming" }), join("C:\\Users\\u\\AppData\\Roaming", "McNeel", "Rhinoceros", "packages", "8.0", "ShapeDiver"));
});

test("package-line scripts name a package that cannot exist", () => {
  const scripts = packageLineScripts("abc123");
  assert.match(scripts.csharp, /^#r "nuget: shapediver-eval-no-such-package-abc123, 0\.0\.1"\n/);
  assert.match(scripts.python, /^# r: shapediver-eval-no-such-package-abc123\n/);
  assert.match(scripts.csharpControl, /^#r "System\.Xml"\n/);
});
