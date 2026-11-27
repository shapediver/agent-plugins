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

## Reading Back the JSON

`run_csharp` runs arbitrary code inside Rhino. Every use needs the user's approval first:
show the script, say what it reads or changes, and wait for a yes. Read-only scripts are no
exception. Rules that were hit:

- The script body returns `void`. A `return value;` fails with CS0127. Print with
  `Rhino.RhinoApp.WriteLine(...)`.
- The Grasshopper document is `Grasshopper.Instances.ActiveCanvas.Document`. The injected
  `__rhino_doc__` is the Rhino document.
- A CS1701 warning about `System.Windows.Forms` versions can be ignored.
- To read the App component's output, find it by instance guid in the document and call
  `GetJsonData`. Print the resulting JSON.
- To set a Panel's text, use `GH_Panel.UserText` through `run_csharp`, after the user
  approves the script. No MCP tool does it.
- `GH_Group` has no `ExpireLayout`. Use `group.Attributes.ExpireLayout()`.

## Searching and Placing Components

- Describe by guid when a display name collides with a parameter. Searching for a generic
  name such as "Rectangle" can return a Params/Geometry parameter before the component.
- `g1_connect` and `g1_apply_graph` replace every existing source on the target input by
  default. Pass `replace: false` to add alongside them. A reply that reads "Replaced N
  source(s)" means wires were removed. Re-read the graph to confirm the result.
- A Direct Data Output takes its output name from its nickname.
- A glTF 2.0 Display has a Geometry input and an optional Material input. Its nickname
  becomes the named viewer output.

## Rhino MCP Connection

See `prerequisites.md` for install, connect, and troubleshooting steps.