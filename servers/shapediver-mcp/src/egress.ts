// Egress guard: which hosts the server may call, and which endpoints.
//
// Hosts: `https://` hosts ending in `.shapediver.com`, the configured platform
// URL host (itself a ShapeDiver host, see `policyFor`), and
// `http://127.0.0.1:<port>` for local compute. Every URL the
// server follows (for example a model's `model_view_url`) passes through
// `assertAllowedUrl` first, which prevents SSRF.
//
// Endpoints: a read-only allowlist per API, modelled on the internal analysis
// toolkit's guard. The Platform API uses POST for queries and the Geometry
// Backend uses PUT for credit metrics, so rules are per endpoint, not per method.

export type Service = "platform" | "backend" | "local";

export class EgressError extends Error {
  override readonly name = "EgressError";
}

/** Port range a local compute discovery file may name. TODO(grasshopper-plugin): confirm the range (SS-10371). */
export const LOCAL_PORT_RANGE = { min: 1024, max: 65535 } as const;

export interface EgressPolicy {
  /** Origin of the configured platform URL, e.g. `https://app.shapediver.com`. */
  readonly platformOrigin: string;
}

/**
 * The platform URL decides where the access key is sent, so it must be a ShapeDiver host
 * (main plan, Security: "the server calls only *.shapediver.com"; M1 plan D9): `https://`,
 * `shapediver.com` or a subdomain, default port, no user info, no path, query or fragment.
 * Dedicated systems on other hosts come with M5.
 */
export function policyFor(platformUrl: string): EgressPolicy {
  const url = parseUrl(platformUrl);
  if (url.protocol !== "https:") throw new EgressError("SHAPEDIVER_PLATFORM_URL must use https://");
  if (url.username !== "" || url.password !== "") throw new EgressError("SHAPEDIVER_PLATFORM_URL must not contain user info");
  if (!isPlatformHost(url.hostname)) throw new EgressError("SHAPEDIVER_PLATFORM_URL must be a ShapeDiver host (shapediver.com or *.shapediver.com)");
  if (url.port !== "") throw new EgressError("SHAPEDIVER_PLATFORM_URL must use the default https port");
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") throw new EgressError("SHAPEDIVER_PLATFORM_URL must be an origin without a path, query or fragment");
  return { platformOrigin: url.origin };
}

/** `shapediver.com` itself or a subdomain of it. */
export function isPlatformHost(hostname: string): boolean {
  return hostname.toLowerCase() === "shapediver.com" || isShapeDiverHost(hostname);
}

function parseUrl(raw: string): URL {
  try {
    return new URL(raw);
  } catch {
    throw new EgressError("invalid URL");
  }
}

export function isShapeDiverHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host.endsWith(".shapediver.com") && /^[a-z0-9.-]+$/.test(host) && !host.includes("..");
}

export function isLocalComputeUrl(url: URL): boolean {
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.port === "") return false;
  const port = Number(url.port);
  return Number.isInteger(port) && port >= LOCAL_PORT_RANGE.min && port <= LOCAL_PORT_RANGE.max;
}

/**
 * Throws unless `raw` is a URL the server may call for `service`:
 * platform → the configured platform origin; backend → `https://*.shapediver.com`
 * (default port) or the platform origin; local → `http://127.0.0.1:<port>`.
 * Returns the parsed URL.
 */
export function assertAllowedUrl(policy: EgressPolicy, service: Service, raw: string): URL {
  const url = parseUrl(raw);
  if (url.username !== "" || url.password !== "") throw new EgressError("URLs with user info are not allowed");
  if (service === "local") {
    if (!isLocalComputeUrl(url)) throw new EgressError(`local compute is only reachable on http://127.0.0.1:<port>, not ${url.origin}`);
    return url;
  }
  if (url.protocol !== "https:") throw new EgressError(`only https:// is allowed, not ${url.protocol}`);
  if (url.origin === policy.platformOrigin) return url;
  if (service === "platform") throw new EgressError(`Platform calls go only to ${policy.platformOrigin}, not ${url.origin}`);
  if (url.port !== "" || !isShapeDiverHost(url.hostname)) {
    throw new EgressError(`host ${url.host} is not a ShapeDiver host (*.shapediver.com)`);
  }
  return url;
}

// ---------------------------------------------------------------------------
// Endpoint allowlists

/** Geometry Backend token scopes the server may request, per purpose. */
export const ALLOWED_TOKEN_SCOPES: ReadonlySet<string> = new Set(["group.analytics", "group.view", "group.export"]);

/** Embeds that would return tickets or model tokens; never requested. */
const BLOCKED_EMBEDS: ReadonlySet<string> = new Set([
  "ticket",
  "backend_ticket",
  "author_ticket",
  "token_view",
  "token_export",
  "token_owner",
  "token_export_fallback",
  "token_owner_fallback",
]);

type Rule = readonly [method: string, path: RegExp];
const ID = "[^/]+";

const PLATFORM_RULES: readonly Rule[] = [
  ["POST", /^\/oauth\/token$/],
  ["GET", new RegExp(`^/api/v1/users/${ID}$`)],
  ["GET", new RegExp(`^/api/v1/models/${ID}$`)],
  ["POST", /^\/api\/v1\/models\/query$/],
  ["POST", /^\/api\/v1\/saved_states\/query$/],
  ["POST", /^\/api\/v1\/tokens$/],
  ["POST", /^\/api\/v1\/user_credit_metrics\/query$/],
  ["POST", /^\/api\/v1\/organization_credit_metrics\/query$/],
  ["POST", /^\/api\/v1\/notifications\/query$/],
];

const BACKEND_RULES: readonly Rule[] = [
  ["GET", new RegExp(`^/api/v2/model/${ID}$`)],
  ["GET", new RegExp(`^/api/v2/model/${ID}/(computations|sessions)$`)],
  ["PUT", /^\/api\/v2\/analytics\/credit-metrics$/],
  // Sessions for get_model_interface, compute and export (consume credits).
  ["POST", new RegExp(`^/api/v2/model/${ID}/session$`)],
  ["PUT", new RegExp(`^/api/v2/session/${ID}/(output|export)(/cache)?$`)],
  ["POST", new RegExp(`^/api/v2/session/${ID}/close$`)],
];

const LOCAL_RULES: readonly Rule[] = [
  ["POST", new RegExp(`^/api/v2/ticket/${ID}$`)],
  ["PUT", new RegExp(`^/api/v2/session/${ID}/(output|export)(/cache)?$`)],
  ["POST", new RegExp(`^/api/v2/session/${ID}/close$`)],
];

function embedsOf(url: URL, body: unknown): string[] {
  const out: string[] = [];
  for (const value of url.searchParams.getAll("embed")) out.push(...value.split(","));
  for (const value of url.searchParams.getAll("embed[]")) out.push(value);
  if (body !== null && typeof body === "object" && "embed" in body) {
    const embed = (body as { embed?: unknown }).embed;
    if (Array.isArray(embed)) out.push(...embed.map(String));
    else if (typeof embed === "string") out.push(...embed.split(","));
  }
  return out.map((e) => e.trim());
}

/** Throws unless the call is on the read-only allowlist of its service. */
export function assertAllowedEndpoint(service: Service, method: string, url: URL, body?: unknown): void {
  const m = method.toUpperCase();
  const path = url.pathname;
  const rules = service === "platform" ? PLATFORM_RULES : service === "backend" ? BACKEND_RULES : LOCAL_RULES;
  if (!rules.some(([rm, rx]) => rm === m && rx.test(path))) {
    throw new EgressError(`${m} ${path} is not on the read-only allowlist for the ${service} API`);
  }
  if (service !== "platform") return;
  const blocked = embedsOf(url, body).filter((e) => BLOCKED_EMBEDS.has(e));
  if (blocked.length > 0) {
    throw new EgressError(`embedding ${blocked.join(", ")} is blocked: tickets and model tokens are credentials`);
  }
  if (path === "/api/v1/tokens") {
    const scope = (body as { scope?: unknown } | undefined)?.scope;
    const scopes = Array.isArray(scope) ? scope.map(String) : [];
    if (scopes.length === 0 || !scopes.every((s) => ALLOWED_TOKEN_SCOPES.has(s))) {
      throw new EgressError(`Geometry Backend tokens may only use scopes ${[...ALLOWED_TOKEN_SCOPES].join(", ")}`);
    }
  }
}
