// Live check of the Grasshopper skill's library scripts: `npm run eval:rhino-scripts`.
//
// Through the runner's own connection to Rhino MCP (rhino-control.ts) it builds the eval's test
// definition in a new Grasshopper document, runs each library script with fixed sample data, and
// checks what it printed, what the canvas holds afterwards, that the script added exactly one
// Grasshopper undo step, and that one undo restores the state before it. It also records two
// facts the skill relies on: whether Rhino MCP's own g1_place_component adds an undo step, and
// Grasshopper's autosave settings. It writes no file; the test document is closed by the next
// reset, like the task runner's.
//
// Needs Rhino 9 (or 8 with the Rhino MCP Platform package) running with Grasshopper, the
// ShapeDiver plugin and MCPStart, and no other router connected.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { PLUGIN_DIR, REPO_ROOT } from "../../build/src/paths.ts";
import { runCli } from "./cli-common.ts";
import { csharpOutput, csharpString, readCanvas, resetDefinition, withData, withRhino, type RhinoControl } from "./rhino-control.ts";

export const SCRIPTS_DIR = join(REPO_ROOT, PLUGIN_DIR, "skills", "shapediver-appbuilder-grasshopper", "scripts");

/** Where Rhino keeps the ShapeDiver package for a Rhino major version (macOS and Windows). */
export function packagesDir(rhinoVersion: string, platform = process.platform, env = process.env): string {
  const base = platform === "win32" ? join(env.APPDATA ?? "", "McNeel", "Rhinoceros") : join(homedir(), "Library", "Application Support", "McNeel", "Rhinoceros");
  return join(base, "packages", `${rhinoVersion}.0`, "ShapeDiver");
}

/** Compares two dotted versions numerically; missing parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The newest version folder name in `dir`, or undefined. */
export function newestPackage(names: readonly string[]): string | undefined {
  return names.filter((name) => /^\d+(\.\d+)*$/.test(name)).sort(compareVersions).at(-1);
}

/**
 * V4: scripts whose package line names a package that does not exist, so nothing can be installed,
 * and a control that references a local assembly with `#r`: if the control fails to compile too,
 * run_csharp does not process `#r` lines at all.
 */
export function packageLineScripts(suffix: string): { csharp: string; csharpControl: string; python: string } {
  const name = `shapediver-eval-no-such-package-${suffix}`;
  return {
    csharp: `#r "nuget: ${name}, 0.0.1"\nConsole.WriteLine("PACKAGE-LINE ran past the package line");`,
    csharpControl: `#r "System.Xml"\nConsole.WriteLine("PACKAGE-LINE ran past a local #r line");`,
    python: `# r: ${name}\nprint("PACKAGE-LINE ran past the package line")`,
  };
}

export { withData };

/** Lines of a script's output that start with `prefix`. */
export function linesWith(output: string, prefix: string): string[] {
  return output.split(/\r?\n/).filter((line) => line.startsWith(prefix));
}

/** C# that prints the active document's undo count as `UNDO <n>`, after an undo when `undo` is set. */
export function undoScript(undo: boolean): string {
  return `var doc = Grasshopper.Instances.ActiveCanvas.Document;
${undo ? "doc.UndoServer.PerformUndo();\ndoc.NewSolution(false);\n" : ""}Console.WriteLine("UNDO " + doc.UndoServer.UndoCount + " " + string.Join(" / ", doc.UndoServer.UndoNames));`;
}

/** Parses `UNDO <n>`. */
export function undoCount(output: string): number {
  const match = /^UNDO (\d+)/m.exec(output);
  if (match === null) throw new Error(`no undo count in: ${output.trim().slice(0, 300)}`);
  return Number(match[1]);
}

/** C# that prints properties of the objects with these guids (and their parameters) as one line each. */
export function stateScript(ids: readonly string[]): string {
  return `var doc = Grasshopper.Instances.ActiveCanvas.Document;
foreach (var text in new[] { ${ids.map(csharpString).join(", ")} })
{
    var obj = doc.FindObject(new Guid(text), false);
    if (obj == null) { Console.WriteLine("STATE " + text + " missing"); continue; }
    var line = "STATE " + text + " nickname=" + obj.NickName;
    var active = obj as Grasshopper.Kernel.IGH_ActiveObject;
    if (active != null) line += " enabled=" + !active.Locked;
    var preview = obj as Grasshopper.Kernel.IGH_PreviewObject;
    if (preview != null) line += " preview=" + !preview.Hidden;
    var slider = obj as Grasshopper.Kernel.Special.GH_NumberSlider;
    if (slider != null) line += " value=" + slider.CurrentValue + " min=" + slider.Slider.Minimum + " max=" + slider.Slider.Maximum;
    var panel = obj as Grasshopper.Kernel.Special.GH_Panel;
    if (panel != null) line += " text=" + panel.UserText;
    var comp = obj as Grasshopper.Kernel.IGH_Component;
    if (comp != null)
    {
        line += " inputs=" + comp.Params.Input.Count;
        foreach (var input in comp.Params.Input)
        {
            var expression = input as Grasshopper.Kernel.Parameters.IGH_ExpressionParameter;
            line += " " + input.NickName + ":" + input.DataMapping + (input.Simplify ? ",simplify" : "") + (input.Reverse ? ",reverse" : "") + (expression != null && !string.IsNullOrEmpty(expression.Expression) ? ",expr=" + expression.Expression : "");
        }
    }
    Console.WriteLine(line);
}`;
}

interface Check {
  name: string;
  pass: boolean;
  detail: string;
}

async function csharp(control: RhinoControl, script: string): Promise<string> {
  return csharpOutput(await control.call("run_csharp", { script }, 120_000));
}

/** Runs one library script and checks its undo step: count +1, and one undo restores `ids`. */
async function checkScript(
  control: RhinoControl,
  name: string,
  script: string,
  ids: readonly string[],
  expect: (output: string, after: string) => string | undefined,
): Promise<Check[]> {
  const before = await csharp(control, stateScript(ids));
  const undoBefore = undoCount(await csharp(control, undoScript(false)));
  const output = await csharp(control, script);
  const after = await csharp(control, stateScript(ids));
  const undoAfter = undoCount(await csharp(control, undoScript(false)));
  const problem = expect(output, after);
  const checks: Check[] = [{ name, pass: problem === undefined, detail: problem ?? output.trim().split("\n").slice(0, 3).join(" | ") }];
  checks.push({ name: `${name}: one undo step`, pass: undoAfter === undoBefore + 1, detail: `undo count ${undoBefore} -> ${undoAfter}` });
  if (undoAfter === undoBefore + 1) {
    await csharp(control, undoScript(true));
    const restored = await csharp(control, stateScript(ids));
    checks.push({ name: `${name}: undo restores`, pass: restored.trim() === before.trim(), detail: restored.trim() === before.trim() ? "state as before" : `before: ${before.trim()} | after undo: ${restored.trim()}` });
  }
  return checks;
}

/** Runs a library script that must change nothing: no undo step, same state, and `expect` in its output. */
async function checkNoChange(control: RhinoControl, name: string, script: string, ids: readonly string[], expect: RegExp): Promise<Check> {
  const before = await csharp(control, stateScript(ids));
  const undoBefore = undoCount(await csharp(control, undoScript(false)));
  const output = await csharp(control, script);
  const after = await csharp(control, stateScript(ids));
  const undoAfter = undoCount(await csharp(control, undoScript(false)));
  const problem = !expect.test(output) ? `output: ${output.trim().slice(0, 300)}` : undoAfter !== undoBefore ? `undo count ${undoBefore} -> ${undoAfter}` : after.trim() !== before.trim() ? `state changed: ${after.trim()}` : undefined;
  return { name, pass: problem === undefined, detail: problem ?? `${output.trim().split("\n")[0] ?? ""}; no undo step, state unchanged` };
}

export interface CheckOptions {
  scriptsDir?: string;
  /** The ShapeDiver package folder to compare read.cs's version with (V3). */
  packages?: string;
  /** Also run V4 (package lines in run_csharp and run_python). */
  packageLines?: boolean;
}

export async function runChecks(control: RhinoControl, options: CheckOptions = {}): Promise<{ checks: Check[]; facts: string[] }> {
  const scriptsDir = options.scriptsDir ?? SCRIPTS_DIR;
  const script = (file: string): string => readFileSync(join(scriptsDir, file), "utf8");
  const checks: Check[] = [];
  const facts: string[] = [];
  await resetDefinition(control, undefined);
  const { objects } = readCanvas(await control.call("g1_get_canvas_graph", { include_data: false }));
  const byNickname = (nickname: string): string => {
    const found = objects.find((object) => (object as { outputs?: { nickName?: string }[] }).outputs?.[0]?.nickName === nickname);
    const id = (found as { id?: string } | undefined)?.id;
    if (id === undefined) throw new Error(`no ${nickname} on the test definition`);
    return id;
  };
  const height = byNickname("Height");
  const width = byNickname("Width");
  const app = (objects.find((object) => object.name === "App") as { id?: string } | undefined)?.id;
  const panel = (objects.find((object) => object.name === "Panel") as { id?: string } | undefined)?.id;
  if (app === undefined || panel === undefined) throw new Error("the test definition has no App component or Panel");

  // read.cs, as written: versions, App JSON, messages.
  const read = await csharp(control, script("read.cs"));
  const versions = linesWith(read, "VERSION ");
  checks.push({ name: "read.cs: versions", pass: versions.length === 3 && versions.some((line) => /^VERSION ShapeDiver \d/.test(line)), detail: versions.join(" | ") });
  const installed = /^VERSION ShapeDiver (\S+)/m.exec(read)?.[1];
  if (options.packages !== undefined) {
    const folder = existsSync(options.packages) ? newestPackage(readdirSync(options.packages)) : undefined;
    checks.push({
      name: "read.cs: version matches the package",
      pass: installed !== undefined && folder !== undefined && compareVersions(installed, folder) === 0,
      detail: `read.cs ${installed ?? "none"}, newest package folder ${folder ?? "none"} in ${options.packages}`,
    });
  }
  checks.push({ name: "read.cs: App JSON", pass: linesWith(read, `APP ${app}: ok=True`).length === 1 && read.includes('"version": "1.0"'), detail: linesWith(read, "APP ").join(" | ") });
  checks.push({ name: "read.cs: messages", pass: linesWith(read, "MESSAGE").length > 0, detail: linesWith(read, "MESSAGE").slice(0, 2).join(" | ") });
  const readData = await csharp(control, withData(script("read.cs"), { data: [height, app], limit: 2 }));
  checks.push({ name: "read.cs: data", pass: linesWith(readData, `DATA ${height}`).length === 1 && readData.includes("0.25"), detail: linesWith(readData, "DATA ").join(" | ") });
  const readUndo = undoCount(await csharp(control, undoScript(false)));
  checks.push({ name: "read.cs: no undo step", pass: readUndo === 0, detail: `undo count ${readUndo} on a fresh document` });

  checks.push(
    ...(await checkScript(control, "values.cs", withData(script("values.cs"), { [height]: { min: 0, max: 10, value: 7.5, decimals: 1 }, [panel]: "changed by values.cs" }), [height, panel], (output, after) =>
      linesWith(output, "SET ").length !== 2 ? "expected two SET lines" : !after.includes("value=7.5") || !after.includes("text=changed by values.cs") ? `state: ${after.trim()}` : undefined,
    )),
  );
  // Moving a slider's range above its current maximum (min 20 > max 10).
  checks.push(
    ...(await checkScript(control, "values.cs: range moved up", withData(script("values.cs"), { [height]: { min: 20, max: 30, value: 25 } }), [height], (output, after) =>
      linesWith(output, "SET ").length !== 1 ? `expected one SET line: ${output.trim()}` : !/value=25(\.0+)? min=20(\.0+)? max=30(\.0+)?/.test(after) ? `state: ${after.trim()}` : undefined,
    )),
  );
  checks.push(await checkNoChange(control, "values.cs: wrong values change nothing", withData(script("values.cs"), { [height]: "text", [panel]: 5 }), [height, panel], /SKIPPED/));
  checks.push(await checkNoChange(control, "values.cs: bad slider part changes nothing", withData(script("values.cs"), { [height]: { min: 0, max: 10, decimals: "two" } }), [height], /SKIPPED/));
  checks.push(await checkNoChange(control, "values.cs: invalid DATA", script("values.cs").replace(/^const string DATA = .*$/m, 'const string DATA = "{not json";'), [height, panel], /^ERROR: /m));
  checks.push(
    ...(await checkScript(control, "inputs.cs", withData(script("inputs.cs"), { [app]: "all" }), [app], (output, after) =>
      linesWith(output, `SET ${app}`).length !== 1 ? "expected one SET line" : /inputs=1(\s|$)/.test(after) ? `no inputs added: ${after.trim()}` : undefined,
    )),
  );
  checks.push(await checkNoChange(control, "inputs.cs: nothing to add changes nothing", withData(script("inputs.cs"), { [app]: 1 }), [app], /added 0/));
  checks.push(await checkNoChange(control, "inputs.cs: wrong value changes nothing", withData(script("inputs.cs"), { [app]: 2.5 }), [app], /SKIPPED/));
  const undoBeforePlace = undoCount(await csharp(control, undoScript(false)));
  const place = JSON.parse(await control.call("g1_place_component", { selector: "Construct Point", x: 400, y: 100 })) as { payload?: { id?: string } };
  const point = place.payload?.id;
  const undoAfterPlace = undoCount(await csharp(control, undoScript(false)));
  facts.push(`g1_place_component added ${undoAfterPlace - undoBeforePlace} Grasshopper undo step(s)`);
  if (point === undefined) throw new Error("g1_place_component returned no id");
  checks.push(
    ...(await checkScript(
      control,
      "props.cs",
      withData(script("props.cs"), { [app]: { nickname: "AppTest", enabled: false }, [width]: { nickname: "WidthTest" }, [point]: { preview: false, inputs: { X: { graft: true, reverse: true, expression: "x*2" } } } }),
      [app, width, point],
      (output, after) =>
        output.includes("SKIPPED") ? `skipped: ${linesWith(output, "SET ").join(" | ")}` : !after.includes("nickname=AppTest enabled=False") || !after.includes("nickname=WidthTest") || !/X:Graft,reverse,expr=x\*2/.test(after) ? `state: ${after.trim()}` : undefined,
    )),
  );
  checks.push(await checkNoChange(control, "props.cs: unknown properties change nothing", withData(script("props.cs"), { [app]: { colour: "red", 'na"me': true }, [point]: { inputs: { X: { graft: "yes" } } } }), [app, point], /SKIPPED/));
  facts.push(...linesWith(await csharp(control, AUTOSAVE_SCRIPT), "AUTOSAVE"));
  if (options.packageLines === true) {
    const scripts = packageLineScripts(Math.random().toString(36).slice(2, 10));
    for (const [tool, label, text] of [["run_csharp", "run_csharp, unknown package", scripts.csharp], ["run_csharp", "run_csharp, local #r control", scripts.csharpControl], ["run_python", "run_python, unknown package", scripts.python]] as const) {
      let reply: string;
      try {
        reply = csharpOutput(await control.call(tool, { script: text }, 180_000));
      } catch (error) {
        reply = `tool error: ${(error as Error).message}`;
      }
      facts.push(`PACKAGE-LINE ${label}: ${reply.trim().replace(/\s+/g, " ").slice(0, 400)}`);
    }
  }
  return { checks, facts };
}

const AUTOSAVE_SCRIPT = `var t = typeof(Grasshopper.Instances).Assembly.GetType("Grasshopper.Kernel.GH_AutoSaveSettings");
foreach (var p in t.GetProperties()) { if (!p.GetGetMethod().IsStatic) continue; Console.WriteLine("AUTOSAVE " + p.Name + " = " + p.GetValue(null, null)); }`;

const USAGE = `usage: npm run eval:rhino-scripts -- [options]

  --rhino-router <path>   Rhino MCP's rhino-mcp-router (default on macOS: inside Rhino <n>.app)
  --rhino-version <n>     Rhino major version (default 9)
  --scripts-dir <dir>     library scripts to check (default: the skill's scripts/)
  --package-lines         also run a package line naming a package that does not exist through
                          run_csharp and run_python (V4); the only network use is a failed lookup`;

async function main(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({ args: [...argv], options: { "rhino-router": { type: "string" }, "rhino-version": { type: "string", default: "9" }, "scripts-dir": { type: "string" }, "package-lines": { type: "boolean", default: false }, help: { type: "boolean", default: false } } });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const version = values["rhino-version"];
  const command = values["rhino-router"] ?? `/Applications/Rhino ${version}.app/Contents/Frameworks/RhCore.framework/Versions/A/Resources/ManagedPlugIns/RhinoAI.rhp/router/osx-arm64/rhino-mcp-router`;
  if (!existsSync(command)) {
    console.error(`Rhino MCP router not found at ${command}; pass --rhino-router <path>`);
    return 2;
  }
  const { checks, facts } = await withRhino({ command, args: ["-v", version] }, (control) =>
    runChecks(control, { scriptsDir: values["scripts-dir"] ?? SCRIPTS_DIR, packages: packagesDir(version), packageLines: values["package-lines"] }),
  );
  for (const check of checks) console.log(`${check.pass ? "PASS" : "FAIL"} ${check.name}: ${check.detail}`);
  for (const fact of facts) console.log(`FACT ${fact}`);
  return checks.every((check) => check.pass) ? 0 : 1;
}

if (import.meta.main) await runCli(main);
