# UI Patterns A–I — Setup, Controls, Exports, Outputs, Router

---

## Pattern A: Plain HTML with CDN

```html
<script
  src="https://viewer.shapediver.com/v3/latest/bundle.js"
  crossorigin="anonymous"
></script>
<canvas id="sd-canvas"></canvas>

<script>
  let session = null;

  (async () => {
    await SDV.createViewport({
      id: "vp",
      canvas: document.getElementById("sd-canvas"),
    });

    session = await SDV.createSession({
      id: "session",
      ticket: "PASTE_TICKET_HERE",
      modelViewUrl: "PASTE_MODEL_VIEW_URL_HERE",
    });
    session.automaticSceneUpdate = true;

    const params = Object.values(session.parameters)
      .filter((p) => !p.hidden)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    renderUI(params);
  })();

  async function commitParam(id, rawValue) {
    const p = session.parameters[id];
    p.value = toSDValue(p, rawValue);
    await session.customize();
  }
</script>
```

## Pattern B: React / TypeScript with NPM

Helpers used below: `toSDValue` ([parameter-formatting.md](parameter-formatting.md)),
`getSDErrorMessage` ([core-patterns.md](core-patterns.md)) and `ParamControl` (Pattern I).

<!-- example: given
declare function toSDValue(
  param: IParameterApi<unknown>,
  rawValue: unknown,
): unknown;
declare function getSDErrorMessage(e: unknown): string;
type ControlProps = { param: IParameterApi<unknown>; onCommit: (id: string, value: unknown) => void };
declare function ParamControl(props: ControlProps): React.JSX.Element | null;
-->
```tsx
import React, { useEffect, useRef, useState } from "react";
import type {
  IParameterApi,
  ISessionApi,
  IViewportApi,
} from "@shapediver/viewer";

export default function ShapeDiverConfigurator({
  ticket,
  modelViewUrl,
}: {
  ticket: string;
  modelViewUrl: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sessionRef = useRef<ISessionApi | null>(null);
  const viewportRef = useRef<IViewportApi | null>(null);
  const [params, setParams] = useState<IParameterApi<unknown>[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    (async () => {
      if (!canvasRef.current || sessionRef.current) return;
      try {
        const { createViewport, createSession } =
          await import("@shapediver/viewer");
        const viewport = await createViewport({
          id: "vp",
          canvas: canvasRef.current,
        });
        viewportRef.current = viewport;

        const session = await createSession({
          id: "session",
          ticket,
          modelViewUrl,
        });
        session.automaticSceneUpdate = true;

        if (!isMounted) {
          session.close();
          viewport.close();
          return;
        }

        sessionRef.current = session;
        setParams(
          Object.values(session.parameters)
            .filter((p) => !p.hidden)
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
        );
      } catch (e) {
        console.error("ShapeDiver init error:", e);
        if (isMounted) setError(getSDErrorMessage(e));
      }
    })();
    return () => {
      isMounted = false;
      sessionRef.current?.close();
      sessionRef.current = null;
      viewportRef.current?.close();
      viewportRef.current = null;
    };
  }, [ticket, modelViewUrl]);

  async function commitParam(id: string, rawValue: unknown) {
    const session = sessionRef.current;
    if (!session) return;
    const p = session.parameters[id];
    if (!p) return;
    try {
      p.value = toSDValue(p, rawValue) as string;
      await session.customize();
      setError(null);
    } catch (e) {
      console.error("Customize error:", e);
      setError(getSDErrorMessage(e));
    }
  }

  if (error)
    return (
      <div style={{ color: "red", padding: 20 }}>
        <strong>Error:</strong> {error}
      </div>
    );

  return (
    <div style={{ display: "flex", height: "100vh" }}>
      <canvas ref={canvasRef} style={{ flex: 1 }} />
      <div style={{ width: 300 }}>
        {params.map((p) => (
          <ParamControl key={p.id} param={p} onCommit={commitParam} />
        ))}
      </div>
    </div>
  );
}
```

> The canvas must stay mounted while loading or on error; if you want an error view, render
> it as an overlay next to the canvas instead of returning early (see
> [core-patterns.md](core-patterns.md) § React Architectural Rules).

Commit rules for all controls below: [core-patterns.md](core-patterns.md) § Commit Rules.

## Pattern C: StringList Dropdown

```tsx
type ControlProps = {
  param: IParameterApi<unknown>;
  onCommit: (id: string, value: unknown) => void;
};

function DropdownControl({ param: p, onCommit }: ControlProps) {
  const currentIndex = parseInt(String(p.value), 10);
  return (
    <select
      value={currentIndex}
      onChange={(e) => onCommit(p.id, e.target.value)}
    >
      {(p.choices || []).map((label, i) => (
        <option key={i} value={i}>
          {label}
        </option>
      ))}
    </select>
  );
}
```

## Pattern D: Numeric Slider — Int / Float / Even / Odd

Step: Float → `interval ?? 1/10^dp`, Int → `interval ?? 1`, Even/Odd → `interval ?? 2`.

**Uses `useRef` to avoid stale closure. Rounds to `decimalplaces` for Float.**

```tsx
type ControlProps = {
  param: IParameterApi<unknown>;
  onCommit: (id: string, value: unknown) => void;
};

function SliderControl({ param: p, onCommit }: ControlProps) {
  const dp = p.type === "Float" ? (p.decimalplaces ?? 2) : 0;
  const step =
    p.interval ??
    (p.type === "Float"
      ? Math.pow(10, -dp)
      : p.type === "Even" || p.type === "Odd"
        ? 2
        : 1);
  const [display, setDisplay] = useState(parseFloat(String(p.value)));
  const displayRef = useRef(display);

  function handleInput(e: React.FormEvent<HTMLInputElement>) {
    const raw = parseFloat(e.currentTarget.value);
    const rounded = p.type === "Float" ? parseFloat(raw.toFixed(dp)) : raw;
    setDisplay(rounded);
    displayRef.current = rounded;
  }

  function handleCommit() {
    onCommit(p.id, displayRef.current);
  }

  return (
    <input
      type="range"
      min={p.min}
      max={p.max}
      step={step}
      value={display}
      onChange={handleInput}
      onMouseUp={handleCommit}
      onTouchEnd={handleCommit}
      onKeyUp={handleCommit}
    />
  );
}
```

## Pattern E: Color Picker

Commit rule (canonical in [core-patterns.md](core-patterns.md) § Commit Rules): show the
colour from the `input` event (React `onChange`, which fires continuously) into local state
only, and commit once from the native DOM `change` event, which fires when the picker is
closed. Do not commit from React `onChange` or `onMouseUp` (fires when *opening* the picker).
For a live 3D preview while dragging, use Pattern L in
[advanced-patterns.md](advanced-patterns.md); never call `customize()` per movement.

### Pattern E1: Mantine `ColorInput` (NPM / App Builder style)

Not type-checked here (needs `@mantine/core`).

<!-- example: not compiled (imports @mantine/core, not installed) -->
```tsx
import { ColorInput } from "@mantine/core";

function ColorControl({ param: p, onCommit }: ControlProps) {
  const [display, setDisplay] = useState(nativeToPickerColor(String(p.value)));
  return (
    <ColorInput
      value={display}
      onChange={(v) => setDisplay(v)} // display only
      onChangeEnd={(v) => onCommit(p.id, v)} // commit at the end
      format="hex"
    />
  );
}
```

### Pattern E2: Native `<input type="color">` (CDN / vanilla JS / React)

```tsx
type ControlProps = {
  param: IParameterApi<unknown>;
  onCommit: (id: string, value: unknown) => void;
};

function nativeToPickerColor(v: string): string {
  if (v && (v.startsWith("0x") || v.startsWith("0X")))
    return "#" + v.slice(2, 8).toLowerCase(); // RRGGBB, NOT slice(-6)
  return v || "#ffffff";
}

function ColorControl({ param: p, onCommit }: ControlProps) {
  const [display, setDisplay] = useState(nativeToPickerColor(String(p.value)));
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    // Native `change` fires when the picker closes: commit once, here.
    const handleClose = () => onCommit(p.id, el.value);
    el.addEventListener("change", handleClose);
    return () => el.removeEventListener("change", handleClose);
  }, [p.id, onCommit]);

  return (
    <input
      ref={inputRef}
      type="color"
      value={display}
      onChange={(e) => setDisplay(e.target.value)} // display only
    />
  );
}
```

Vanilla JS: `input.addEventListener("input", ...)` for display, `addEventListener("change", ...)`
for the commit.

## Pattern F: Bool Toggle

```tsx
type ControlProps = {
  param: IParameterApi<unknown>;
  onCommit: (id: string, value: unknown) => void;
};

function ToggleControl({ param: p, onCommit }: ControlProps) {
  const checked = p.value === true || p.value === "true";
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onCommit(p.id, e.target.checked)}
    />
  );
}
```

## Pattern G: Export Download Button

```tsx
function ExportButton({
  session,
  exportName,
}: {
  session: ISessionApi;
  exportName: string;
}) {
  const [loading, setLoading] = useState(false);
  async function handleExport() {
    setLoading(true);
    try {
      const exportApi = session.getExportByName(exportName)[0];
      if (!exportApi) return;
      const result = await exportApi.request();
      // result.content is ShapeDiverResponseExportContent[]
      // Each item has: href (download URL), format, contentType?, size?
      const fileUrl = result.content?.[0]?.href;
      if (fileUrl) window.open(fileUrl);
    } catch (e) {
      console.error("Export error:", e);
    } finally {
      setLoading(false);
    }
  }
  return (
    <button onClick={handleExport} disabled={loading}>
      {loading ? "Exporting..." : `Download ${exportName}`}
    </button>
  );
}
```

## Pattern G2: Export with Parameter Overrides

Use `request(parameters?)` to export with specific parameter values without
changing the session state. Pass a map from parameter **ID** to value.

```tsx
function ExportWithOverrides({
  session,
  exportName,
}: {
  session: ISessionApi;
  exportName: string;
}) {
  const [loading, setLoading] = useState(false);
  async function handleExport() {
    setLoading(true);
    try {
      const exportApi = session.getExportByName(exportName)[0];
      if (!exportApi) return;
      // Override specific parameters for this export only
      const lengthParam = session.getParameterByName("Length")[0];
      if (!lengthParam) return;
      const result = await exportApi.request({ [lengthParam.id]: 10 });
      const fileUrl = result.content?.[0]?.href;
      if (fileUrl) window.open(fileUrl);
    } catch (e) {
      console.error("Export error:", e);
    } finally {
      setLoading(false);
    }
  }
  return (
    <button onClick={handleExport} disabled={loading}>
      {loading ? "Exporting..." : `Export with overrides`}
    </button>
  );
}
```

## Pattern H: Data Output Reader

### H1: React hook using `updateCallback`

```tsx
function useDataOutput(session: ISessionApi | null, outputName: string) {
  const [data, setData] = useState<unknown>(null);
  useEffect(() => {
    if (!session) return;
    const output = session.getOutputByName(outputName)[0];
    if (!output) return;
    setData(output.content?.[0]?.data);
    output.updateCallback = () => setData(output.content?.[0]?.data);
    return () => {
      output.updateCallback = null;
    };
  }, [session, outputName]);
  return data;
}
```

### H2: CDN / vanilla JS using `EVENTTYPE_OUTPUT.OUTPUT_UPDATED`

```js
// Global listener for all output updates — useful when monitoring several outputs
SDV.addListener(SDV.EVENTTYPE_OUTPUT.OUTPUT_UPDATED, (e) => {
  const outputEvent = e;
  const outputApi = session.getOutputById(outputEvent.outputId);
  if (outputApi && outputApi.name === "NumberOfSeats") {
    document.getElementById("seat-count").textContent =
      outputApi.content?.[0]?.data ?? "";
  }
});
```

## Pattern I: Dynamic ParamControl Router

<!-- example: given
declare function ToggleControl(props: ControlProps): React.JSX.Element;
declare function SliderControl(props: ControlProps): React.JSX.Element;
declare function DropdownControl(props: ControlProps): React.JSX.Element;
declare function ColorControl(props: ControlProps): React.JSX.Element;
-->
```tsx
type ControlProps = {
  param: IParameterApi<unknown>;
  onCommit: (id: string, value: unknown) => void;
};

function ParamControl({ param, onCommit }: ControlProps) {
  const label = param.displayname || param.name;
  switch (param.type) {
    case "Bool":
      return (
        <label>
          {label}: <ToggleControl param={param} onCommit={onCommit} />
        </label>
      );
    case "Int":
    case "Even":
    case "Odd":
    case "Float":
      return (
        <label>
          {label}: <SliderControl param={param} onCommit={onCommit} />
        </label>
      );
    case "StringList":
      return (
        <label>
          {label}: <DropdownControl param={param} onCommit={onCommit} />
        </label>
      );
    case "Color":
      return (
        <label>
          {label}: <ColorControl param={param} onCommit={onCommit} />
        </label>
      );
    case "String":
      return (
        <label>
          {label}:{" "}
          <input
            type="text"
            defaultValue={String(param.value)}
            onBlur={(e) => onCommit(param.id, e.target.value)}
          />
        </label>
      );
    case "File":
      return (
        <label>
          {label}:
          <input
            type="file"
            accept={(param.format || []).join(",") || undefined}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onCommit(param.id, file);
            }}
          />
        </label>
      );
    default:
      return null;
  }
}
```
