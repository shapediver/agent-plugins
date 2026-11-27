# Attribute Visualization — Color-Code Geometry by Data

Visualize data attributes (analysis results, cost data, structural metrics) as color-coded
geometry overlays.

Uses `@shapediver/viewer.features.attribute-visualization` (NPM) or
`SDVAttributeVisualization` (CDN).

---

## What Are Attributes?

Attributes are **key-value pairs** that can be attached at every level of the
[scene tree](https://help.shapediver.com/doc/the-scene-tree). They are stored inside
[sdTF](https://github.com/shapediver/sdTF) data produced by the ShapeDiver Grasshopper
Plugin. The number and type of attributes does not have to be consistent across the scene
tree — they can be freely chosen by the model author.

Typical use cases: analysis results, cost data, structural metrics, material categories,
zone labels, or any custom per-geometry metadata the model author decides to expose.

Reference:

- Help page: <https://help.shapediver.com/doc/attribute-visualization>
- Full API docs: <https://viewer.shapediver.com/v3/latest/api/features/attribute-visualization/index.html>
- Interactive examples: <https://viewer.shapediver.com/v3/examples/index.html#attribute%20visualization>

---

## Prerequisites

- Set `loadSdtf: true` in session creation options.
- Use renderer type `RENDERER_TYPE.ATTRIBUTES`.

---

## Setup

```ts
import { SDTF_TYPEHINT } from "@shapediver/viewer";
import {
  AttributeVisualizationEngine,
  ATTRIBUTE_VISUALIZATION,
} from "@shapediver/viewer.features.attribute-visualization";

const attrVizEngine = new AttributeVisualizationEngine(viewport);
```

CDN: `new SDVAttributeVisualization.AttributeVisualizationEngine(viewport)`.

---

## Configure Layers

<!-- example: given
import type {
  AttributeVisualizationEngine,
} from "@shapediver/viewer.features.attribute-visualization";
declare const attrVizEngine: AttributeVisualizationEngine;
-->
```ts
attrVizEngine.layers["layerName"].opacity = 0.5;
attrVizEngine.layers["layerName"].color = "#ff0000";
attrVizEngine.updateLayers(attrVizEngine.layers);
```

---

## Define Attributes

<!-- example: given
import type {
  AttributeVisualizationEngine,
} from "@shapediver/viewer.features.attribute-visualization";
declare const attrVizEngine: AttributeVisualizationEngine;
-->
```ts
// Values and counts come from the engine's overview of the loaded sdTF data.
const info = attrVizEngine.overview["my_attribute"]?.find((o) => o.typeHint === SDTF_TYPEHINT.STRING);
if (info?.values && info.countForValue) {
  const attribute: IStringAttribute = {
    key: "my_attribute",
    type: SDTF_TYPEHINT.STRING,
    values: info.values,
    countForValue: info.countForValue,
    visualization: ATTRIBUTE_VISUALIZATION.GREEN_WHITE_RED,
  };
  attrVizEngine.updateAttributes([attribute]);
}
```

Number attributes (`INumberAttribute`) take `min` and `max` instead of `values` and
`countForValue`; colour attributes need only `key` and `type`. `visualization` is an
`ATTRIBUTE_VISUALIZATION` value or a custom gradient.

---

## Inspect Available Attributes

<!-- example: given
import type {
  AttributeVisualizationEngine,
} from "@shapediver/viewer.features.attribute-visualization";
declare const attrVizEngine: AttributeVisualizationEngine;
-->
```ts
const overview = attrVizEngine.overview;
```

`overview` maps each attribute key to a list of entries, one per type hint, with `count` and,
depending on the type, `values` and `countForValue` or `min` and `max`.

---

## Gotchas

- `loadSdtf: true` must be set when creating the session — it cannot be enabled after the
  fact. Without it, no attribute data is available.
- Layer names come from the model's sdTF data. Read `attrVizEngine.overview` to discover
  available layers and attribute keys before configuring.
- The visualization palette (e.g., `GREEN_WHITE_RED`) maps attribute values to colors
  automatically. Choose a palette that matches the data semantics.
