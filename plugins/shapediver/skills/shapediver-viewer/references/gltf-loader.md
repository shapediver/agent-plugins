# glTF Loader — Loading External glTFs

Reference: <https://help.shapediver.com/doc/gltf-loader>

ShapeDiver uses the [glTF format](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) to transfer geometric data between servers and the viewer. You can enrich the scene coming from Grasshopper with external glTF/glb assets using the `DataEngine` API.

## Loading External glTFs

`DataEngine.instance.loadContent()` loads an external glTF or glb file and **returns a
`Promise<ITreeNode>`**; it does not insert the node into the scene. Await it, add the node to
`sceneTree.root` (or another attached parent) and call `updateVersion()`:

```ts
import { DataEngine, sceneTree } from "@shapediver/viewer";

const loaded = await DataEngine.instance.loadContent({
  format: "gltf",
  href: "https://example.com/model.glb",
});
sceneTree.root.addChild(loaded);
sceneTree.root.updateVersion();
```

### CDN Usage

```html
<script
  src="https://viewer.shapediver.com/v3/latest/bundle.js"
  crossorigin="anonymous"
></script>
<script>
  (async () => {
    const viewport = await SDV.createViewport({
      id: "vp",
      canvas: document.getElementById("canvas"),
    });
    const session = await SDV.createSession({
      id: "session",
      ticket: "PASTE_YOUR_TICKET_HERE",
      modelViewUrl: "PASTE_YOUR_MODEL_VIEW_URL_HERE",
    });

    // Load an external glTF/glb and attach it to the scene
    const loaded = await SDV.DataEngine.instance.loadContent({
      format: "gltf",
      href: "https://example.com/model.glb",
    });
    SDV.sceneTree.root.addChild(loaded);
    SDV.sceneTree.root.updateVersion();
  })();
</script>
```

### NPM Usage

Same as the example above (`import { DataEngine, sceneTree } from "@shapediver/viewer"`).

## API Reference

- [`DataEngine.loadContent()`](https://viewer.shapediver.com/v3/latest/api/classes/DataEngine.html#loadContent)

## glTF Preview Tool

To preview how a glTF will look in the ShapeDiver viewer, use: <https://viewer.shapediver.com/v3/latest/gltf/index.html>
