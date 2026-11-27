# Three.js Objects

Reference: <https://help.shapediver.com/doc/three-js-objects>

The ShapeDiver Viewer uses [three.js](https://threejs.org/) internally. You can add custom
three.js objects to the scene tree and access the three.js objects created by the Viewer.

## Background

The scene tree is built from nodes (`ITreeNode`). Each node can have 0-n child nodes and
0-n data items (`ITreeNodeData`) representing geometry, materials, animations, etc.
When a node is created or updated (`updateVersion()`), the Viewer processes it and creates
three.js `Object3D` instances per node and per data item. These are stored in the
`convertedObject` property (type `unknown`), keyed by viewport ID.

## Adding Custom Three.js Objects

Use `ThreejsData` to add any three.js `Object3D` to the scene tree.

### Imports

**NPM:**

```ts
import { TreeNode, ThreejsData } from "@shapediver/viewer";
import * as THREE from "three";
```

**CDN:** Use `SDV.TreeNode` and `SDV.ThreejsData`. The single Viewer bundle exposes only
`SDV`, `SDVInteractions`, `SDVAttributeVisualization`, `SDVDrawingTools` and
`SDVTransformationTools`; it does **not** define a `THREE` global. Creating your own
`Object3D` instances needs a separately supplied three.js build. For anything beyond a quick
demo use the NPM setup with a `three` version compatible with the Viewer (3.22.4 depends on
three 0.184.0; a newer `three`/`@types/three` such as 0.187 fails type-checking against `ThreejsData`), or ask the user how they supply `THREE`.

### Example — Add a Torus

```ts
import { sceneTree } from "@shapediver/viewer";
import * as THREE from "three";

// create a node that contains our data
const threejsNode = new TreeNode();

// create an Object3D and add it to the node as a data item
const obj = new THREE.Object3D();
threejsNode.data.push(new ThreejsData(obj));

// add any kind of three.js items to that object
const geometry = new THREE.TorusGeometry(10, 3, 16, 100);
const material = new THREE.MeshBasicMaterial({ color: 0xffff00 });
const torus = new THREE.Mesh(geometry, material);
obj.add(torus);

// add the node to the scene tree and update
sceneTree.root.addChild(threejsNode);
sceneTree.root.updateVersion();
```

Access the scene tree by importing `sceneTree` from `@shapediver/viewer`, or via
`SDV.sceneTree` (CDN). A viewport has no `sceneTree` property.

## Accessing Three.js Data

Objects in the scene tree are converted into three.js objects. You can access and manipulate
them, but customization requests will overwrite your changes.

- **`node.convertedObject[viewport.id]`**: the converted three.js `Object3D` for the node,
  keyed by viewport ID (typed `unknown`; narrow it, e.g. with `instanceof THREE.Object3D`)
- **`data.convertedObject[viewport.id]`**: the converted three.js object for a data item
  such as `GeometryData`, keyed by viewport ID
- **`node.updateCallbackConvertedObject`**: `((newObj, oldObj, viewport) => void) | null`,
  invoked when the node's converted object changes (e.g. after a customization). Use it to
  reapply manual modifications. To react to an output's node being replaced, use
  `output.updateCallback` instead.

### Example — Access Geometry Meshes

<!-- example: given
import type { IOutputApi } from "@shapediver/viewer";
declare const output: IOutputApi;
-->
```ts
import { GeometryData, type ITreeNode } from "@shapediver/viewer";

// create a callback that is executed whenever the node changes
const cb = (newNode?: ITreeNode) => {
  if (!newNode) return;
  // traverse all data that is in the scene tree below this node
  newNode.traverseData((d) => {
    // for every geometry data, log the three.js objects, which in this case is the Mesh
    if (d instanceof GeometryData) {
      console.log(d.convertedObject[viewport.id]);
    }
  });
};

// assign the output callback and call it once
output.updateCallback = cb;
cb(output.node);
```

## Additional Examples

See the [viewer examples page — three.js section](https://viewer.shapediver.com/v3/examples/index.html#three.js).
