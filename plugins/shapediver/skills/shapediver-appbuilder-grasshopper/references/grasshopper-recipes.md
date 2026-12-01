# Grasshopper Recipes for App Builder

Details that were verified against a live Grasshopper session through McNeel's Rhino MCP.
Component names are the display names in the ShapeDiver plugin. Search for them with
`g1_search_components` and describe them before use. Placeholders in angle brackets come
from the user.

## Toolbar With a Parameter

No toolbar component existed when this was written. Check again first. If one exists,
use it instead of this recipe.

Target JSON (shape at App Builder 1.12; re-read the types at the chosen ref):

```json
{
  "version": "1.0",
  "containers": [
    {
      "name": "toolbar",
      "props": { "id": "<container id>", "side": "<side>", "align": "<align>" },
      "groups": [[{ "type": "parameter", "props": { "name": "<parameter name>" } }]]
    }
  ]
}
```

`side` is one of `top`, `bottom`, `left`, `right`. `align` is one of `start`, `center`,
`end`. Only `props.id` is required. Add only the optional props the user asked for.

Component chain:

1. A Panel holding `<parameter name>` feeds **Parameter Control** (Name input).
   The name must match the Grasshopper parameter, for example the nickname of a slider.
2. Parameter Control output feeds **Parse JSON**.
3. **Construct JSON** "insert parameter": Data = the Parse JSON output, AddressString =
   `.groups[0][0]`. It creates the nested arrays.
4. A second **Construct JSON** "toolbar fields": Object = the first Construct JSON
   output. Data = **Entwine** of the values (`toolbar`, `<container id>`, `<side>`,
   `<align>`). AddressString = **Merge** of the matching address panels (`.name`,
   `.props.id`, `.props.side`, `.props.align`). One Panel per value and per address.
5. The second Construct JSON output goes to the **App** component's Containers input.

Why Entwine for the data and Merge for the addresses: Construct JSON takes the addresses
as a list and the data as a tree with one branch per address. Entwine builds that tree.
Merge builds a list.

If Construct JSON warns "Number of addresses is different from number of data object
branches", the data was merged into one branch. Replace that Merge with Entwine.

The App component kept the extra fields `groups`, `side`, and `align` in its output.

## Scripts in Rhino

`run_csharp` runs code inside Rhino as the user. Which scripts to run, and what to ask first or
never do, is in SKILL.md, "Code in Rhino": the library scripts in `scripts/` first, a script of
your own only when no tool or library script does the job. Rules that were hit:

- The script body returns `void`. A `return value;` fails with CS0127. Print with
  `Rhino.RhinoApp.WriteLine(...)`.
- The Grasshopper document is `Grasshopper.Instances.ActiveCanvas.Document`. The injected
  `__rhino_doc__` is the Rhino document.
- A CS1701 warning about `System.Windows.Forms` versions can be ignored.
- To read the App component's output, the plugin version, runtime messages or a parameter's
  data, run `scripts/read.cs` (it calls the App component's `GetJsonData`).
- To set a nickname, enable or disable a component, hide its preview, or set a parameter's
  graft, flatten, simplify, reverse or expression, run `scripts/props.cs`.
- To set a Panel's text, a Boolean Toggle or a Number Slider's value or range, run
  `scripts/values.cs` with the object guids and values in its `DATA` line. No Rhino MCP tool
  sets a stored value.
- To add inputs to a component whose inputs grow with the "+" (the App component, Addition),
  run `scripts/inputs.cs`. No Rhino MCP tool adds inputs to a component.
- `GH_Group` has no `ExpireLayout`. Use `group.Attributes.ExpireLayout()`.

## Searching and Placing Components

- Describe by guid when a display name collides with a parameter. Searching for a generic
  name such as "Rectangle" can return a Params/Geometry parameter before the component.
- `g1_connect` and `g1_apply_graph` replace every existing source on the target input by
  default. Pass `replace: false` to add alongside them. A reply that reads "Replaced N
  source(s)" means wires were removed. Re-read the graph to confirm the result.
- Merge and Entwine add an input by themselves when their last input is wired. To feed
  them N values, wire D1, D2, D3, ... in order; wiring to an input that does not exist yet
  fails. The App component and Addition do not grow this way: use `scripts/inputs.cs`.
- To insert an item into a list that a Merge builds in order (for example the panels that
  name the controls of a Parameter Control), keep one wire per input, as users read a
  Merge: move the later sources one input down, starting with the last, into the free input
  Merge keeps at the end (if there is none, add one with `scripts/inputs.cs`); then wire the
  new source into the freed input. `g1_connect` replaces the target input's wire by default,
  so each move also removes the old one. For Width after Floor Height in D2: Floor Count from
  D3 to D4, then Width into D3. Do not add a second Merge, and do not put two sources on one
  input: that works (an input keeps its sources in wiring order) but nobody sees the order
  on the canvas.
- `g1_place_slider` returned an error on every call in Rhino 9.1 (McNeel issue #172). Place
  sliders with `g1_apply_graph` (its `sliders` list) or with `g1_place_component` and the
  Number Slider guid, then set the range and value with `scripts/values.cs`.
- A Direct Data Output takes its output name from its nickname; set it with `scripts/props.cs`.
- A glTF 2.0 Display has a Geometry input and an optional Material input. Its nickname
  becomes the named viewer output; set it with `scripts/props.cs`.

## Rhino MCP Connection

See `prerequisites.md` for install, connect, and troubleshooting steps.