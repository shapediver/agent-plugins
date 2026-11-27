# Name Filters — Targeting Nodes in the Scene Tree

The `nameFilter` property is an array of dot-separated pattern strings used to specify
which scene tree nodes an interaction feature should apply to. Where it lives depends on the
type (declarations `@shapediver/viewer.shared.types` 3.22.4):

| Interaction type                  | Where the name filter is                                                        |
| :-------------------------------- | :------------------------------------------------------------------------------ |
| Selection (`ISelectionParameterProps`) | top-level `nameFilter: string[]`                                           |
| Gumball, rectangle transform      | top-level `nameFilter: string[]` (they extend the selection props) |
| Dragging (`IDraggingParameterProps`) | **no** top-level `nameFilter`; each `objects[].nameFilter` is a single string |

`IInteractionParameterProps` (the general base, wrapped by `IInteractionParameterSettings`)
has no `nameFilter`.

**When a model author configures an interaction parameter in Grasshopper, the name filter
is included in the parameter's settings.** Read it through `getInteractionProps()`
([parameter-output-export-api.md](parameter-output-export-api.md) § Interaction settings) —
do NOT hardcode name filters.

---

## Pattern Syntax

Each entry in the `nameFilter` array is a **dot-separated string** with the following
structure:

```
<outputName>.<nodeName1>.<nodeName2>. ...
```

| Segment    | Description                                                          |
| :--------- | :------------------------------------------------------------------- |
| First part | The **output name** (matches the output's display name in the model) |
| Rest       | Hierarchical **node names** within that output's scene subtree       |

### Wildcards

The `*` character can be used as a wildcard:

- `*` as a **full segment** matches **any node name** at that level
- `*` within a segment matches **any substring** at that position (e.g., `Chair*` matches `Chair_1`, `ChairLeg`, etc.)

---

## How the Scene Tree Maps to Name Filters

The ShapeDiver viewer builds a scene tree from model outputs. The hierarchy is:

```
session.node
├── Output "Chairs"
│   ├── "Chair_1"
│   │   ├── "Seat"
│   │   └── "Leg"
│   └── "Chair_2"
│       ├── "Seat"
│       └── "Leg"
└── Output "Table"
    └── "TableTop"
```

Name filter patterns match against this hierarchy starting from the output name:

| Pattern               | Matches                                                               |
| :-------------------- | :-------------------------------------------------------------------- |
| `Chairs`              | The entire "Chairs" output node and its children                      |
| `Chairs.Chair_1`      | Only the "Chair_1" node under "Chairs"                                |
| `Chairs.Chair_1.Seat` | Only the "Seat" node inside "Chair_1"                                 |
| `Chairs.*.Seat`       | "Seat" nodes inside any direct child of "Chairs" (both chairs' seats) |
| `Chairs.Chair*`       | Any node under "Chairs" whose name starts with "Chair"                |
| `*`                   | All outputs (every top-level output node)                             |
| `*.*.Seat`            | Any "Seat" node two levels deep in any output                         |

---

## Library Utility Functions

The `@shapediver/viewer.features.interaction` package (CDN: `SDVInteractions`) exports
utility functions for converting and applying name filters. **Use these instead of writing
custom traversal code.**

| Function                        | Purpose                                                                              |
| :------------------------------ | :----------------------------------------------------------------------------------- |
| `convertUserDefinedNameFilters` | Converts `nameFilter` strings into `OutputNodeNameFilterPatterns` keyed by output ID |
| `gatherNodesForPattern`         | Traverses the scene tree and collects nodes matching a pattern                       |
| `matchNodesWithPatterns`        | Given output patterns and an array of nodes, returns matching dot-separated names    |
| `addInteractionData`            | Adds `InteractionData` to a node with proper component scoping                       |
| `getNodesByName`                | Finds scene tree nodes across sessions by their dot-separated names                  |
| `checkNodeNameMatch`            | Checks if a single node matches a dot-separated name                                 |

---

## Using `nameFilter` with Interaction Features

The `nameFilter` controls which nodes are eligible for interaction. When present in
the parameter's settings (under `props`), use it to target specific nodes instead of
making the entire session node interactive.

### Reading `nameFilter` from Parameter Settings

```ts
import {
  isSelectionParameterApi,
  isDraggingParameterApi,
  type ISelectionParameterProps,
  type IDraggingParameterProps,
} from "@shapediver/viewer";

const selectionParam = Object.values(session.parameters).find(
  isSelectionParameterApi,
);
if (selectionParam) {
  const settings = getInteractionProps<ISelectionParameterProps>(
    selectionParam.settings,
  );
  const nameFilter = settings.nameFilter; // string[] | undefined
  // e.g., ["Chairs.Chair_1", "Chairs.Chair_2"]
}

// Gumball / rectangle transform: same, top-level nameFilter (IGumballTransformParameterProps,
// IRectangleTransformParameterProps extend the selection props).

// Dragging has no top-level nameFilter, only one string per draggable object:
const dragParam = Object.values(session.parameters).find(
  isDraggingParameterApi,
);
if (dragParam) {
  const drag = getInteractionProps<IDraggingParameterProps>(dragParam.settings);
  const perObjectFilters = (drag.objects ?? []).map((o) => o.nameFilter);
}
```

### Converting Name Filters to Patterns

Use `convertUserDefinedNameFilters` to convert the user-defined `nameFilter` strings
into patterns keyed by output ID. This maps the output name (first segment) to the
correct output ID.

<!-- example: given
declare const nameFilter: string[];
-->
```ts
import {
  convertUserDefinedNameFilters,
  gatherNodesForPattern,
  addInteractionData,
  type NodeNameFilterPattern,
} from "@shapediver/viewer.features.interaction";

// Build an outputId → outputName mapping from the session
const outputIdsToNamesMapping: Record<string, string> = {};
Object.entries(session.outputs).forEach(([outputId, output]) => {
  outputIdsToNamesMapping[outputId] = output.name;
});

// Convert nameFilter strings into patterns grouped by output ID
const patterns = convertUserDefinedNameFilters(
  nameFilter, // string[] from extracted settings.nameFilter
  outputIdsToNamesMapping,
);
// patterns: { [outputId]: NodeNameFilterPattern[] }
```

CDN: `SDVInteractions.convertUserDefinedNameFilters(...)`.

### Finding Nodes by Pattern

Use `gatherNodesForPattern` to traverse an output node's children and collect all
matching nodes:

<!-- example: given
import type {
  OutputNodeNameFilterPatterns,
} from "@shapediver/viewer.features.interaction";
declare const patterns: OutputNodeNameFilterPatterns;
-->
```ts
for (const [outputId, outputPatterns] of Object.entries(patterns)) {
  const outputNode = session.outputs[outputId]?.node;
  if (!outputNode) continue;

  const availableNodes: Record<string, { node: ITreeNode; name: string }> = {};
  for (const pattern of outputPatterns) {
    if (pattern.length === 0) {
      // Empty pattern = match the entire output node
      availableNodes[outputNode.id] = {
        node: outputNode,
        name: session.outputs[outputId].name,
      };
    } else {
      for (const child of outputNode.children) {
        gatherNodesForPattern(
          child,
          pattern,
          session.outputs[outputId].name,
          availableNodes,
          0, // start index
        );
      }
    }
  }

  // Add interaction data to each matched node
  Object.values(availableNodes).forEach(({ node }) => {
    addInteractionData(node, { select: true, hover: true }, componentId);
  });
}
```

**Important:** The `componentId` must match the `componentId` used when creating the
`SelectManager` and `HoverManager` (see [interactions-selection.md](interactions-selection.md)).

**Re-applying after `customize()`:** Output nodes are replaced on every `customize()`
call. Use `output.updateCallback` to clean up old nodes and mark new ones:

<!-- example: given
import type { IOutputApi } from "@shapediver/viewer";
declare const output: IOutputApi;
-->
```ts
output.updateCallback = (newNode, oldNode) => {
  // Clean up InteractionData from old node (scoped to this componentId)
  if (oldNode) {
    oldNode.traverse((n) => {
      for (const data of [...n.data]) {
        if (
          data instanceof InteractionData &&
          data.restrictedManagers.includes(componentId)
        ) {
          n.removeData(data);
          n.updateVersion();
        }
      }
    });
  }
  // Mark new node with interaction data
  if (newNode) {
    // ... run gatherNodesForPattern + addInteractionData on newNode ...
  }
};
```

CDN: `SDVInteractions.gatherNodesForPattern(...)`, `SDVInteractions.addInteractionData(...)`.

### Finding Nodes by Name (for Restore / Gumball / Transform)

Use `getNodesByName` to find nodes across sessions by their dot-separated names
(e.g., when restoring selection state or creating a gumball on selected nodes):

<!-- example: given
declare const sessionApis: ISessionApi[];
declare const selectedNodeNames: string[];
-->
```ts
import { getNodesByName } from "@shapediver/viewer.features.interaction";

// sessionApis = array of ISessionApi objects
const nodesAndNames = getNodesByName(sessionApis, selectedNodeNames);
// Returns: { node: ITreeNode, name: string }[]
```

CDN: `SDVInteractions.getNodesByName(...)`.

### Without `nameFilter` (Fallback)

When `nameFilter` is `undefined` or empty, apply interaction data to the entire session
node using `addInteractionData`. This makes all geometry interactive:

```ts
import { addInteractionData } from "@shapediver/viewer.features.interaction";

addInteractionData(session.node, { select: true, hover: true }, componentId);
```

---

## Gotchas

- **Always normalize settings with `getInteractionProps()` first.** Reading
  `param.settings.nameFilter` directly can return `undefined` (wrapped runtime shape), which
  causes the code to skip the name filter path and mark the entire `session.node` — **this
  makes the entire model turn grey on hover** because effects apply to all geometry.
- **Always read `nameFilter` from the extracted settings** — it is configured by the Grasshopper
  model author. Do not hardcode filter patterns.
- The first segment of each pattern is the **output name**, not a node name. Use
  `convertUserDefinedNameFilters` to resolve output names to output IDs.
- `*` matches a **single level** of the hierarchy, not multiple levels. `Chairs.*` matches
  direct children of "Chairs" but not grandchildren.
- Node names in the scene tree correspond to object names set via the ShapeDiver `name`
  attribute in Grasshopper (a reserved attribute).
- The same pattern syntax is used across all interaction types — selection, dragging,
  gumball, rectangle transform, and restrictions — but dragging supplies it per object
  (`objects[].nameFilter`, a single string), while selection, gumball and rectangle use the
  top-level array. Do not read a `nameFilter` field on dragging settings.
- For gumball/rectangle, `objects[].nameFilter` applies to dragging only.
- Use `addInteractionData` instead of manually pushing `new InteractionData()` — it handles
  component scoping (`restrictedManagers`) so multiple interaction parameters on the same
  model don't interfere with each other. The `componentId` passed here must match the
  `componentId` used when creating `SelectManager` and `HoverManager`.
- Use `node.removeData(data)` to remove `InteractionData` during cleanup. Filter by
  `data.restrictedManagers.includes(componentId)` to remove only data from a specific
  interaction parameter without affecting others.
