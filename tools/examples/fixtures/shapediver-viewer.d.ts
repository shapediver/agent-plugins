// Values the viewer examples take as given.
declare const session: import("@shapediver/viewer").ISessionApi;
declare const viewport: import("@shapediver/viewer").IViewportApi;
declare const camera: import("@shapediver/viewer").ICameraApi;
/** The CDN bundle's global (`window.SDV`). */
declare const SDV: typeof import("@shapediver/viewer");
/** Canvas id or viewport id passed to the interaction managers. */
declare const componentId: string;
/** Embedding ticket and model view URL from the model's Developers page. */
declare const ticket: string;
declare const modelViewUrl: string;
declare const canvas: HTMLCanvasElement;

// Parameter and interaction objects the interaction examples take as given
// (created once on the page, typed by the parameter kind they refer to).
declare const selectionParam: import("@shapediver/viewer").ISelectionParameterApi;
declare const dragParam: import("@shapediver/viewer").IDraggingParameterApi;
declare const gumballParam: import("@shapediver/viewer").IGumballTransformParameterApi;
declare const interactionEngine: import("@shapediver/viewer.features.interaction").InteractionEngine;
/** Normalizes param.settings (see parameter-output-export-api.md, Interaction settings). */
declare function getInteractionProps<P extends object>(
  settings: P | { type: string; props: P },
): P;
/** The selection manager created in interactions-selection.md (single or multi). */
declare const selectManager: import("@shapediver/viewer.features.interaction").SelectManager | import("@shapediver/viewer.features.interaction").MultiSelectManager;
