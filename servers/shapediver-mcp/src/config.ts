// Build-time constants of the shapediver-local server.

declare const __SHAPEDIVER_MCP_VERSION__: string | undefined;

/** Server version; the build injects the version of plugins/shapediver/plugin.json. */
export const SERVER_VERSION: string =
  typeof __SHAPEDIVER_MCP_VERSION__ === "string" ? __SHAPEDIVER_MCP_VERSION__ : "0.0.0-dev";

export const SERVER_NAME = "shapediver-local";

/**
 * Platform API client id sent with the access-key password grant on `/oauth/token` and as
 * `X-ShapeDiver-Client` on every `/api/v1` call (the platform checks that the two match).
 *
 * No OAuth work is needed for this (M1 plan, D7): the platform signs in an access key through
 * the password grant for any client that allows access keys (`allow_apitoken`), has no
 * allowed-origins limit (a Node server sends no `Origin`) and requires no feature. The client
 * id is public, not a secret; the client has no secret. This is the platform's existing
 * "Generic application" client, which ShapeDiver's own tools already use with access keys
 * against production. A dedicated "ShapeDiver MCP" client with the same settings can replace
 * it later (a platform admin creates it) for separate usage tracking.
 *
 * An empty value keeps every account tool at "not connected: OAuth client not configured".
 */
export const SHAPEDIVER_MCP_CLIENT_ID = "827bcbdc-8a5c-481a-b09a-e498074d91ca";

export const DEFAULT_PLATFORM_URL = "https://app.shapediver.com";

export const USER_AGENT = `shapediver-mcp/${SERVER_VERSION}`;

/** Limits that keep tool results small and structured. */
export const LIMITS = {
  /** Longest string kept in a tool result; longer strings are cut and marked. */
  maxString: 2000,
  /** Longest user-authored text (names, descriptions, messages) kept in a result. */
  maxText: 500,
  /** Most items of any array in a tool result. */
  maxArray: 200,
  /** Most records read from the computation log per model and call. */
  maxLogRecords: 50_000,
  /** Most sessions read from session analytics per call. */
  maxSessions: 50_000,
  /** Most models one analysis call may cover. */
  maxModels: 10,
  /** Most fields kept per object in a tool result (review X05). */
  maxKeys: 200,
  /** Deepest nesting kept in a tool result; deeper values are replaced by a marker. */
  maxDepth: 12,
  /** Largest serialized tool result; a larger one is replaced by a structured summary. */
  maxResultBytes: 256 * 1024,
  /** Largest HTTP response body read from any API (a computation log page is far smaller). */
  maxResponseBytes: 32 * 1024 * 1024,
} as const;

/** Network timeouts in milliseconds. */
export const TIMEOUTS = {
  request: 90_000,
  /** The session-start status line; the hook process itself is killed after 8 s. */
  status: 6_000,
  /** Longest time compute and export wait for delayed results. */
  computeWait: 120_000,
} as const;

/** Treat tokens as expired this many seconds early. */
export const TOKEN_EXPIRY_MARGIN_S = 120;
