# Session API (`ISessionApi`)

A session represents an instance of a model hosted on a ShapeDiver Geometry Backend.

### Creation & Configuration

```ts
const session = await SDV.createSession({
  id: "session",
  ticket,
  modelViewUrl,
});
```

- **`customizeOnParameterChange`** (default: `false`): When `true`, triggers `customize()`
  on every `param.value` change. **⚠️ Do NOT enable this.** Combined with `onInput` handlers,
  every drag movement triggers a server request.

### Customization

- **`session.customize(parameterValues?, force?, waitForViewportUpdate?)`**: Sends parameter
  values to backend. Returns `Promise<ITreeNode>`. Always `await` it.
  - `parameterValues`: optional `{ [paramId]: value }` shorthand (IDs, see below).
  - `force`: calls the backend even if no parameters changed (default `false`).
  - `waitForViewportUpdate`: resolves only when geometry is visible.
- **`session.customizeParallel(parameterValues)`**: Runs customization without affecting
  current state. Node must be manually inserted.
- **`session.customizeResult(parameterValues)`**: Returns raw backend response only.
- **`session.cancelCustomization()`**: Cancels in-progress customization.

#### Customize Shorthand

`customize()` accepts a map **from parameter ID to value** and sets each `param.value` before
customizing. The keys are IDs, not names: in 3.22.4 `SessionApi.customize` indexes
`session.parameters[key]`, so a name used as key throws (the help-center examples that show
names are not matched by the published implementation). Resolve a name to its ID first;
several parameters can share a name, so handle zero or multiple matches.

```ts
import type { ISessionApi } from "@shapediver/viewer";

async function setByName(session: ISessionApi, values: Record<string, unknown>) {
  const byId: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(values)) {
    const matches = session.getParameterByName(name);
    if (matches.length !== 1)
      throw new Error(`Expected one parameter named "${name}", found ${matches.length}`);
    byId[matches[0].id] = value;
  }
  await session.customize(byId);
}

await setByName(session, { Length: 1500, "Material Color": "#ff0000" });

// Known IDs: pass them directly
await session.customize({ PARAMETER_ID: 1500 });
```

**When to use which:**

- **Shorthand**: simple updates where you know parameter IDs and don't need type conversion
  or validation.
- **Step-by-step** (`param.value = ...; await session.customize()`): when using `toSDValue()`
  ([parameter-formatting.md](parameter-formatting.md)), when building dynamic UIs from
  `session.parameters`, or when you need `param.isValid()` checks.

### Parameter & Output Access

Parameters, outputs, and exports can all be looked up by **name** or **ID** — use
whichever the user provides.

- **`session.parameters`**: `{ [id]: IParameterApi }` dictionary (keyed by ID).
- **`session.getParameterByName(name)`**: returns `IParameterApi[]` (multiple can share a name).
- **`session.getParameterById(id)`**: returns `IParameterApi | null`.
- **`session.getParameterByType(type)`**: returns `IParameterApi[]`.
- **`session.exports`**: `{ [id]: IExportApi }` dictionary (keyed by ID).
- **`session.getExportByName(name)`** / **`getExportById(id)`** / **`getExportByType(type)`**: lookup exports.
- **`session.outputs`**: `{ [id]: IOutputApi }` dictionary (keyed by ID).
- **`session.getOutputByName(name)`** / **`getOutputById(id)`** / **`getOutputByFormat(format)`**.
- **`session.parameterValues`**: read-only snapshot of current values.
- **`session.parameterSessionValues`**: snapshot from last successful `customize()`.
- **`session.parameterDefaultValues`**: model defaults.
- **`session.resetParameterValues(force?)`**: resets all to defaults and customizes.

Some models also define **dynamic parameters** in their AppBuilder output — these are
not found in `session.parameters` but in the `"AppBuilder"` output JSON. See
[dynamic-parameters.md](dynamic-parameters.md).

- **`session.updateOutputs()`**: applies pending scene tree changes from `updateOutputContent()`
  calls made with `preventUpdate: true`.
- **`session.close()`**: terminates session and frees resources.

### Session History

- **`session.canGoBack()`** / **`session.canGoForward()`**: check history state.
- **`session.goBack()`** / **`session.goForward()`**: returns `Promise<ITreeNode>`.

### Model States

A **model state** is a Geometry Backend object that stores a parameter configuration with optional
screenshot, custom data, and AR scene. Each model state gets a unique ID for later retrieval
(e.g., via URL parameter). Do not confuse model states with **saved states**, which are Platform
Backend objects with their own CRUD and sharing API. See
`shapediver-platform-backend/references/platform-backend-concepts.md`. Viewer code creates and
applies model states only.

- **`session.createModelState(parameterValues?, omitSessionParameterValues?, image?, data?, arScene?)`**: creates a model state in the Geometry Backend. Returns `Promise<string>` (model state id).
- **`session.getModelState(modelStateId?)`**: retrieves a model state.
- **`session.customizeWithModelState(modelState)`**: applies a model state's parameter values.
- Model states expire after **6 months of inactivity** (the timer resets each time the state is accessed). Can be applied across models (matched by id/name).
- There is **no user-facing way to list a model's states**: the Viewer only supports get/create/apply by ID, and the Geometry Backend's list operation is restricted to ShapeDiver's own systems. Store the IDs you create (database, URL, user record).
- Use `modelStateId` in `createSession` options to apply a state at init time.

```ts
// Save current state with a screenshot
const stateId = await session.createModelState(
  {}, // use current parameter values
  false, // include session values
  () => viewport.getScreenshot(), // screenshot function
  { label: "User Config #1" }, // custom data (any object)
  async () => await viewport.convertToGlTF(), // optional AR scene
);
// stateId can be stored in a database or passed via URL
```

```ts
// Load a model state at session creation time (avoids a round-trip)
const session = await SDV.createSession({
  id: "session",
  ticket,
  modelViewUrl,
  modelStateId: "MODEL_STATE_ID",
});

// Apply a model state to an existing session
await session.customizeWithModelState("MODEL_STATE_ID");
// Or pass the full model state object:
const state = await session.getModelState("MODEL_STATE_ID");
await session.customizeWithModelState(state);
```

### File Uploads & glTF

- **`session.uploadFileParameters(values)`**: uploads files for file parameters.
- **`session.convertToGlTF(convertForAR?)`**: converts session scene to glTF Blob.
- **`session.uploadSDTF(arrayBuffers)`**: uploads sdTF files.
- **`session.loadSdtf`** (default: `false`): load SDTF data.

### JWT & Settings

JWT (JSON Web Token) authorization adds an extra security layer for production models.
When enabled on the platform, all API requests require a valid JWT.

- **`session.jwtToken`**: current JWT token (read-only).
- **`session.setJwtToken(token)`**: set a new JWT token.
- **`session.refreshJwtToken`**: callback `() => Promise<string>` — called automatically
  when the current token expires. Set this to a function that fetches a fresh token
  from your backend.

```ts
// Set initial JWT at session creation
const session = await SDV.createSession({
  id: "session",
  ticket,
  modelViewUrl,
  jwtToken: "INITIAL_JWT_TOKEN",
});

// Auto-refresh when token expires
session.refreshJwtToken = async () => {
  const response = await fetch("/api/shapediver/token");
  const { token } = await response.json();
  return token;
};
```

See [API Authorization docs](https://help.shapediver.com/doc/api-authorization) for
backend token generation and the full security flow.

- **`session.saveSettings(viewportId?)`** / **`session.resetSettings(sections?)`** / **`session.applySettings(response, sections?)`**: viewport settings persistence.
- **`session.saveDefaultParameterValues()`**: saves current values as defaults.
- **`session.saveUiProperties()`**: saves displayname, order, hidden, tooltip.

### Credit Usage

- Each browser session consumes **at least one credit** per active 10-minute chunk. Short
  computations inside an active chunk have no per-output-request charge, but computations of
  10 seconds or more cost an additional credit per complete 10-second chunk, and export
  requests cost credits too. See [Credits](https://help.shapediver.com/doc/credits). Sessions
  opened through a backend ticket (general mode) are accounted per request, not by this rule.

### Session Update Callback

- **`session.updateCallback`**: `(newNode?, oldNode?) => void | Promise<void>` — called when
  the session's scene tree node is replaced.
