# Parameter Value Formatting & `toSDValue()`

Ready-to-use formatting rules and the `toSDValue()` conversion function for the parameter
types that need conversion (File values pass through unchanged).

For dynamic parameters (defined in the AppBuilder output, not in `session.parameters`),
see [dynamic-parameters.md](dynamic-parameters.md).

---

## Parameter Value Formatting

### Bool

<!-- example: given
declare const param: IParameterApi<unknown>;
-->
```ts
param.value = true; // JS boolean
param.value = "true"; // string — both work
```

### Int / Float / Even / Odd

<!-- example: given
declare const param: IParameterApi<unknown>;
declare const rawValue: string;
-->
```ts
// Int
param.value = String(parseInt(rawValue, 10));

// Float — use decimalplaces if defined
const dp = param.decimalplaces != null ? param.decimalplaces : undefined;
param.value =
  dp != null ? parseFloat(rawValue).toFixed(dp) : String(parseFloat(rawValue));
```

### StringList

Value is the **numeric index** as a string (not the label). For `CHECKLIST` visualization
(`param.visualization === "checklist"`), comma-separated indices: `"0,2"`.

<!-- example: given
declare const param: IParameterApi<unknown>;
declare const selectedIndex: number;
-->
```ts
param.value = String(selectedIndex); // e.g. "2"
```

Option elements must use index as value:

```html
<option value="0">Red</option>
<option value="1">Green</option>
```

### Color

Native format is `0xRRGGBBAA` (10 chars). Browser `<input type="color">` only accepts `#RRGGBB`.

<!-- example: given
declare const param: IParameterApi<unknown>;
declare const e: React.ChangeEvent<HTMLInputElement>;
-->
```ts
function nativeToPickerColor(v: string): string {
  if (v && (v.startsWith("0x") || v.startsWith("0X")))
    return "#" + v.slice(2, 8).toLowerCase(); // RRGGBB — NOT slice(-6)
  return v || "#ffffff";
}
param.value = e.target.value; // "#rrggbb" passes validation
```

### String

Pass directly. If `defval` suggests structured data (JSON, semicolons, etc.), **ask the user
for the expected format** before generating code.

### File

Pass `File`, `Blob`, or URL string. Uploaded automatically on `customize()`.
For file parameters, use `param.format` to check accepted MIME types (e.g., `["image/png", "image/jpeg"]`).

### `toSDValue()` Reference

```ts
import type { IParameterApi } from "@shapediver/viewer";

function toSDValue(param: IParameterApi<unknown>, rawValue: unknown): unknown {
  switch (param.type) {
    case "Bool":
      return typeof rawValue === "boolean" ? rawValue : rawValue === "true";
    case "Int":
    case "Even":
    case "Odd":
      return String(parseInt(String(rawValue), 10));
    case "Float": {
      const dp = param.decimalplaces != null ? param.decimalplaces : undefined;
      const n = parseFloat(String(rawValue));
      return dp != null ? n.toFixed(dp) : String(n);
    }
    case "StringList":
      // Single choice: one index. CHECKLIST: comma-separated indices such as "0,2".
      return param.visualization === "checklist"
        ? String(rawValue)
        : String(parseInt(String(rawValue), 10));
    case "File":
      // File, Blob or URL string: pass through so customize() uploads it.
      return rawValue;
    default:
      return String(rawValue);
  }
}
```

For a `CHECKLIST` built from an index array, serialize with `indices.join(",")` (no
duplicates, every index within `choices`). Assign the result with
`param.value = toSDValue(param, raw) as string`; the setter validates the value.
