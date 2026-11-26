// Build-time constants of the shapediver-local server.

declare const __SHAPEDIVER_MCP_VERSION__: string | undefined;

/** Server version; the build injects the version of plugins/shapediver/plugin.json. */
export const SERVER_VERSION: string =
  typeof __SHAPEDIVER_MCP_VERSION__ === "string" ? __SHAPEDIVER_MCP_VERSION__ : "0.0.0-dev";

export const SERVER_NAME = "shapediver-local";

/**
 * OAuth client id sent with the password grant on `/oauth/token`.
 *
 * TODO(platform): register an OAuth client for the MCP server. Until a client id
 * is registered, this stays empty and every account tool reports
 * "not connected: OAuth client not configured". Never invent a client id.
 */
export const SHAPEDIVER_MCP_CLIENT_ID = "";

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
} as const;

/** Network timeouts in milliseconds. */
export const TIMEOUTS = {
  request: 90_000,
  status: 3_000,
  /** Longest time compute and export wait for delayed results. */
  computeWait: 120_000,
} as const;

/** Treat tokens as expired this many seconds early. */
export const TOKEN_EXPIRY_MARGIN_S = 120;
