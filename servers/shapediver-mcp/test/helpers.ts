// Test helpers: a routed fetch mock (no network) and a context factory.

import { ServerContext } from "../src/context.ts";
import type { ContextOptions } from "../src/context.ts";
import type { LocalDiscovery } from "../src/local/discovery.ts";

export const PLATFORM = "https://app.shapediver.com";
export const BACKEND = "https://sdr8euc1.eu-central-1.shapediver.com";

/** Builds an unsigned JWT-shaped token at runtime (no token literals in the repository). */
export function fakeJwt(claims: Record<string, unknown>): string {
  const b64 = (v: unknown): string => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${b64({ alg: "none", typ: "JWT" })}.${b64(claims)}.c2ln${"x".repeat(8)}`;
}

export const KEY_ID = `kid-${"a1".repeat(8)}`;
export const KEY_SECRET = `sec-${"b2".repeat(12)}`;

export const CONNECTED_ENV = {
  SHAPEDIVER_ACCESS_KEY_ID: KEY_ID,
  SHAPEDIVER_ACCESS_KEY_SECRET: KEY_SECRET,
};

export interface Call {
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
  readonly redirect: RequestInit["redirect"];
}

export interface Reply {
  readonly status?: number;
  readonly body?: unknown;
  /** Raw response text; overrides body. */
  readonly text?: string;
}

export type Handler = (call: Call, url: URL) => Reply | Promise<Reply>;

interface Route {
  readonly method: string;
  readonly pattern: RegExp;
  readonly handler: Handler;
}

export class MockFetch {
  readonly calls: Call[] = [];
  readonly #routes: Route[] = [];

  on(method: string, pattern: RegExp, handler: Handler | Reply): this {
    this.#routes.push({ method, pattern, handler: typeof handler === "function" ? handler : () => handler });
    return this;
  }

  readonly fetch = async (input: string, init: RequestInit): Promise<Response> => {
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>));
    const body = typeof init.body === "string" && init.body !== "" ? JSON.parse(init.body) : undefined;
    const call: Call = { method: init.method ?? "GET", url: input, headers, body, redirect: init.redirect };
    this.calls.push(call);
    const url = new URL(input);
    const route = this.#routes.find((r) => r.method === call.method && r.pattern.test(`${url.origin}${url.pathname}`));
    if (!route) throw new Error(`unexpected request ${call.method} ${url.origin}${url.pathname}`);
    const reply = await route.handler(call, url);
    const text = reply.text ?? (reply.body === undefined ? "" : JSON.stringify(reply.body));
    return new Response(text, { status: reply.status ?? 200, headers: { "content-type": "application/json" } });
  };

  callsTo(pattern: RegExp): Call[] {
    return this.calls.filter((c) => pattern.test(c.url));
  }
}

export const NOW = Date.UTC(2026, 10, 26, 12, 0, 0);
export const USER_ID = "u-0001";
export const ORG_ID = "o-0001";

export const platformToken = fakeJwt({ sub: USER_ID, exp: NOW / 1000 + 3600, scope: "models-read tokens users-read" });
export const backendTokenValue = fakeJwt({ sub: "backend", exp: NOW / 1000 + 900, scope: "group.analytics" });

export function makeContext(fetchMock: MockFetch | null, options: Partial<ContextOptions> = {}): ServerContext {
  return new ServerContext({
    env: CONNECTED_ENV,
    clientId: "test-client",
    now: () => NOW,
    sleep: async () => undefined,
    fetch: fetchMock?.fetch ?? (async () => {
      throw new Error("no network in tests");
    }),
    discovery: options.discovery ?? noDiscovery,
    // Most tests check that a call closes its session; the reuse tests set their own idle time.
    sessionIdleMs: 0,
    ...options,
  });
}

export const noDiscovery: LocalDiscovery = {
  unavailableReason: "Local compute is not available (test)",
  list: async () => [],
};

/** Parses the JSON text of a tool result. */
export function resultData(result: { content: Array<{ type: string; text?: string }> }): Record<string, unknown> {
  const first = result.content[0];
  if (!first || first.type !== "text" || typeof first.text !== "string") throw new Error("no text content");
  return JSON.parse(first.text) as Record<string, unknown>;
}
