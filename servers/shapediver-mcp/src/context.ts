// Per-process server state: credentials from the environment, the HTTP client
// with its egress policy, the Platform client and local compute discovery.

import { homedir } from "node:os";
import { DEFAULT_PLATFORM_URL, SHAPEDIVER_MCP_CLIENT_ID } from "./config.ts";
import { readCredentials } from "./credentials.ts";
import type { CredentialState, Env } from "./credentials.ts";
import { EgressError, policyFor } from "./egress.ts";
import { HttpClient } from "./http.ts";
import type { FetchLike } from "./http.ts";
import { DirectoryDiscovery, ENV_LOCAL_DISCOVERY_DIR } from "./local/discovery.ts";
import type { LocalDiscovery } from "./local/discovery.ts";
import { KeyedQueue } from "./local/queue.ts";
import { PlatformClient } from "./platform.ts";
import { SESSION_IDLE_MS, SessionPool } from "./session-pool.ts";
import { Redactor } from "./redact.ts";
import { notConnected } from "./results.ts";
import type { ToolOutcome } from "./results.ts";

export interface ContextOptions {
  readonly env: Env;
  readonly fetch?: FetchLike;
  /** Overrides the build-time OAuth client id (tests only). */
  readonly clientId?: string;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly cwd?: string;
  readonly home?: string;
  readonly discovery?: LocalDiscovery;
  /** How long an idle Geometry Backend session stays open for reuse (D24); 0 closes it after each call. */
  readonly sessionIdleMs?: number;
}

export type Connection = { readonly ok: true; readonly platform: PlatformClient } | { readonly ok: false; readonly outcome: ToolOutcome };

export class ServerContext {
  readonly env: Env;
  readonly redactor = new Redactor();
  readonly credentials: CredentialState;
  readonly clientId: string;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly cwd: string;
  readonly home: string;
  readonly discovery: LocalDiscovery;
  readonly localQueue = new KeyedQueue();
  readonly sessions: SessionPool;
  readonly http: HttpClient;
  /** Set when SHAPEDIVER_PLATFORM_URL is not a valid https URL. */
  readonly platformUrlError: string | null;
  #platform: PlatformClient | null = null;

  constructor(options: ContextOptions) {
    this.env = options.env;
    this.credentials = readCredentials(options.env);
    this.clientId = (options.clientId ?? SHAPEDIVER_MCP_CLIENT_ID).trim();
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.cwd = options.cwd ?? process.cwd();
    this.home = options.home ?? homedir();
    this.discovery = options.discovery ?? new DirectoryDiscovery(options.env[ENV_LOCAL_DISCOVERY_DIR]);
    this.sessions = new SessionPool(this.now, options.sessionIdleMs ?? SESSION_IDLE_MS);
    const fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    let urlError: string | null = null;
    let policy;
    try {
      policy = policyFor(this.credentials.platformUrl);
    } catch (error) {
      urlError = error instanceof EgressError ? error.message : "invalid SHAPEDIVER_PLATFORM_URL";
      // Account tools stay off; local compute still works, it needs no platform URL.
      policy = policyFor(DEFAULT_PLATFORM_URL);
    }
    this.http = new HttpClient(fetchImpl, policy, this.redactor, this.sleep);
    this.platformUrlError = urlError;
  }

  /** The Platform client, or the structured "not connected" result explaining why there is none. */
  connection(): Connection {
    if (this.credentials.credentials === null) return { ok: false, outcome: notConnected("credentials_absent") };
    if (this.clientId === "") return { ok: false, outcome: notConnected("oauth_client_not_configured") };
    if (this.platformUrlError !== null) {
      return { ok: false, outcome: { isError: true, data: { connected: false, reason: "platform_url_invalid", detail: this.platformUrlError } } };
    }
    this.#platform ??= new PlatformClient(
      this.http,
      this.credentials.platformUrl,
      this.credentials.credentials,
      this.clientId,
      this.redactor,
      this.now,
    );
    return { ok: true, platform: this.#platform };
  }
}
