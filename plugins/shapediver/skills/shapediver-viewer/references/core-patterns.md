# Core Patterns — Commit, Errors, React Rules

---

## Commit Function

<!-- example: given
declare function toSDValue(param: IParameterApi<unknown>, rawValue: unknown): unknown;
-->
```ts
import type { ISessionApi } from "@shapediver/viewer";

async function commitParam(
  session: ISessionApi,
  paramId: string,
  rawValue: unknown,
) {
  const param = session.parameters[paramId];
  if (!param) return;
  param.value = toSDValue(param, rawValue) as string;
  await session.customize();
}
```

`toSDValue()` is in [parameter-formatting.md](parameter-formatting.md). Passing values
straight to `customize()` is described in [session-api.md](session-api.md) § Customize
Shorthand (keys are parameter IDs).

---

## Commit Rules (canonical)

One rule for every control: **update local display state while the user interacts; commit
(`param.value = ...` then `session.customize()`) once, when the interaction ends.** Changing
values and requesting customization can cause backend requests and HTTP 429 rate limiting
when done on every movement. Do not replace the end-of-interaction commit with a debounced
`customize()`; a debounce still sends requests while the user drags.

| Control           | Display (local state only)          | Commit (once)                                              |
| :---------------- | :---------------------------------- | :--------------------------------------------------------- |
| Slider (range)    | `onInput` / `onChange`              | `onMouseUp` / `onTouchEnd` / `onKeyUp` (value in a `useRef`) |
| Color picker      | `input` event, React `onChange`     | native DOM `change` event via ref (picker closed), or Apply |
| Dropdown (select) | none                                | `onChange` (fires once per selection)                      |
| Checkbox (toggle) | none                                | `onChange` (fires once per click)                          |
| Text / number     | `onChange` (optional)               | `onBlur` (or Enter)                                        |

- React's `onChange` on `<input type="color">` is the DOM `input` event and fires on every
  movement. Use it for display only; commit from a native `change` listener
  ([ui-patterns.md](ui-patterns.md) Pattern E).
- UI libraries (Mantine, MUI, ...): `onChange` updates display state, `onChangeEnd` commits.
- A live 3D colour preview while dragging must not call `customize()`; see
  [advanced-patterns.md](advanced-patterns.md) Pattern L (client-side material mutation).
- Setting `param.value` does not send a request; `session.customize()` does. Leave
  `customizeOnParameterChange` at `false`.

---

## Error Extraction

```ts
function getSDErrorMessage(e: unknown): string {
  if (e && typeof e === "object") {
    const err = e as any;
    if (err.response?.data?.message) return err.response.data.message;
    if (err.error?.message) return err.error.message;
    if (typeof err.message === "string") return err.message;
  }
  return String(e);
}
```

---

## React Architectural Rules

1. **Canvas ref:** Use `useRef` — never state.
2. **Canvas always in DOM:** Never conditionally render the canvas. Use an overlay for loading states.
3. **Strict Mode guard:** `if (!canvasRef.current || sessionRef.current) return;`
   **⚠️** The guard prevents double initialization, but React 18 StrictMode still runs
   cleanup (closing the viewport and destroying the WebGL context) before re-mounting.
   In some environments the canvas WebGL context cannot recover after this, resulting
   in a blank viewport even though the session loaded successfully. If the viewer
   loads but renders a blank canvas, **remove `<React.StrictMode>`** from the root
   render. This is the most reliable fix.
4. **SSR safety:** Dynamic-import inside `useEffect`.
5. **Order:** Viewport before Session.
6. **Parameter sort:** `Object.values(session.parameters).filter(p => !p.hidden).sort((a,b) => (a.order??0) - (b.order??0))`
7. **Cleanup:** `session.close()` + `viewport.close()` in effect cleanup. Use `isMounted` flag.
8. **Error handling:** Show actual errors via `getSDErrorMessage(e)`.
9. **CDN + React:** Always `await loadShapeDiverCDN()` before accessing `window.SDV`.
10. **Commit once at the end of an interaction:** see Commit Rules above.
