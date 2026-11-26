// Platform API client: password-grant login with the access key, the read
// endpoints the tools need, and Geometry Backend tokens. Tokens live in memory
// only and are dropped when the process ends.

import { TOKEN_EXPIRY_MARGIN_S } from "./config.ts";
import type { Credentials } from "./credentials.ts";
import { ApiError } from "./http.ts";
import type { BoundCredential, HttpClient, QueryValue } from "./http.ts";
import type { Redactor } from "./redact.ts";
import { ToolInputError } from "./results.ts";

export interface JwtClaims {
  readonly sub?: string;
  readonly exp?: number;
  readonly iat?: number;
  readonly scope?: string | string[];
  readonly scopes?: string | string[];
  readonly [key: string]: unknown;
}

/**
 * Decodes a JWT payload without verifying it (for exp, sub and scopes only).
 * To verify with a real access key: that the Platform token names the user in
 * `sub` and its scopes in `scope`.
 */
export function jwtClaims(token: string): JwtClaims {
  const part = token.split(".")[1];
  if (!part) return {};
  try {
    const json = Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const claims: unknown = JSON.parse(json);
    return claims !== null && typeof claims === "object" ? (claims as JwtClaims) : {};
  } catch {
    return {};
  }
}

export function scopesOf(claims: JwtClaims): string[] {
  const raw = claims.scope ?? claims.scopes;
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === "string") return raw.split(/[\s,]+/).filter((s) => s !== "");
  return [];
}

/** Platform responses are wrapped in {success, version, data}. */
export function unwrap<T>(response: unknown): T {
  if (response !== null && typeof response === "object" && "data" in response) {
    return (response as { data: T }).data;
  }
  return response as T;
}

interface CachedToken {
  readonly token: string;
  readonly expiresAt: number;
}

export interface BackendToken {
  readonly token: string;
  readonly modelViewUrl: string;
  readonly guids: readonly string[];
  readonly expiresAt: number;
}

export type PlatformRecord = Record<string, unknown>;

export interface Me {
  readonly id: string;
  readonly profile: PlatformRecord | null;
  readonly organizationId: string | null;
  /** Why the profile could not be read, if it could not. */
  readonly profileError?: string;
}

const MODEL_EMBEDS = ["backend_system", "backend_properties", "tags", "user", "accessdomains", "global_accessdomains"];

export class PlatformClient {
  readonly #http: HttpClient;
  readonly #url: string;
  readonly #credentials: Credentials;
  readonly #clientId: string;
  readonly #redactor: Redactor;
  readonly #now: () => number;
  #session: CachedToken | null = null;
  #me: Promise<Me> | null = null;
  readonly #backendTokens = new Map<string, BackendToken>();

  constructor(http: HttpClient, platformUrl: string, credentials: Credentials, clientId: string, redactor: Redactor, now: () => number) {
    this.#http = http;
    this.#url = platformUrl;
    this.#credentials = credentials;
    this.#clientId = clientId;
    this.#redactor = redactor;
    this.#now = now;
    redactor.add(credentials.keySecret);
    redactor.add(credentials.keyId);
  }

  get origin(): string {
    return this.#http.policy.platformOrigin;
  }

  #fresh(expiresAt: number): boolean {
    return expiresAt - TOKEN_EXPIRY_MARGIN_S * 1000 > this.#now();
  }

  /** The Platform bearer token, bound to the platform origin. Logs in when needed. */
  async credential(timeoutMs?: number): Promise<BoundCredential> {
    if (this.#session && this.#fresh(this.#session.expiresAt)) return { token: this.#session.token, origin: this.origin };
    const response = unwrap<Record<string, unknown>>(
      await this.#http.json({
        service: "platform",
        method: "POST",
        url: `${this.#url}/oauth/token`,
        body: {
          grant_type: "password",
          client_id: this.#clientId,
          username: this.#credentials.keyId,
          password: this.#credentials.keySecret,
        },
        headers: { "X-ShapeDiver-Client": this.#clientId },
        timeoutMs,
        retries: timeoutMs ? 0 : undefined,
      }),
    );
    const token = typeof response["access_token"] === "string" ? response["access_token"] : "";
    if (token === "") throw new ApiError(500, "POST", "/oauth/token", "login response contained no access token");
    this.#redactor.add(token);
    if (typeof response["refresh_token"] === "string") this.#redactor.add(response["refresh_token"]);
    const exp = jwtClaims(token).exp;
    const expiresIn = typeof response["expires_in"] === "number" ? response["expires_in"] : 3600;
    this.#session = { token, expiresAt: typeof exp === "number" ? exp * 1000 : this.#now() + expiresIn * 1000 };
    return { token, origin: this.origin };
  }

  /** Claims and expiry of the current Platform token (logs in when needed). */
  async session(timeoutMs?: number): Promise<{ claims: JwtClaims; expiresAt: number }> {
    const { token } = await this.credential(timeoutMs);
    return { claims: jwtClaims(token), expiresAt: this.#session?.expiresAt ?? 0 };
  }

  async #call<T>(method: "GET" | "POST", path: string, body?: unknown, query?: Record<string, QueryValue>, timeoutMs?: number): Promise<T> {
    const send = async (): Promise<T> =>
      unwrap<T>(
        await this.#http.json({
          service: "platform",
          method,
          url: `${this.#url}${path}`,
          query,
          body,
          auth: await this.credential(timeoutMs),
          headers: this.#clientId ? { "X-ShapeDiver-Client": this.#clientId } : undefined,
          timeoutMs,
        }),
      );
    try {
      return await send();
    } catch (error) {
      // An expired session token: log in again once. A missing scope is also a 401; do not retry that.
      if (error instanceof ApiError && error.status === 401 && !error.missingScope) {
        this.#session = null;
        return send();
      }
      throw error;
    }
  }

  get<T>(path: string, query?: Record<string, QueryValue>, timeoutMs?: number): Promise<T> {
    return this.#call<T>("GET", path, undefined, query, timeoutMs);
  }

  post<T>(path: string, body: unknown): Promise<T> {
    return this.#call<T>("POST", path, body);
  }

  /** One page of a `.../query` endpoint. */
  async queryPage(path: string, body: Record<string, unknown>): Promise<{ result: PlatformRecord[]; nextOffset: string | null }> {
    const data = await this.post<{ result?: PlatformRecord[]; pagination?: { next_offset?: string | null } }>(path, body);
    return { result: Array.isArray(data?.result) ? data.result : [], nextOffset: data?.pagination?.next_offset || null };
  }

  /** Every item of a `.../query` endpoint, following `next_offset`, up to `maxItems`. */
  async queryAll(path: string, body: Record<string, unknown>, maxItems: number): Promise<{ items: PlatformRecord[]; complete: boolean }> {
    const items: PlatformRecord[] = [];
    let offset: string | null = null;
    for (;;) {
      const page = await this.queryPage(path, offset ? { ...body, offset } : body);
      items.push(...page.result);
      if (!page.nextOffset) return { items, complete: true };
      if (items.length >= maxItems) return { items: items.slice(0, maxItems), complete: false };
      offset = page.nextOffset;
    }
  }

  /** The signed-in user: id from the token, profile and organization when `users-read` allows. */
  me(): Promise<Me> {
    this.#me ??= (async (): Promise<Me> => {
      const { claims } = await this.session();
      const id = typeof claims.sub === "string" ? claims.sub : "";
      if (id === "") throw new ApiError(500, "POST", "/oauth/token", "the Platform token names no user (no `sub` claim)");
      try {
        const profile = await this.get<PlatformRecord>(`/api/v1/users/${encodeURIComponent(id)}`);
        const org = profile["organization"] as PlatformRecord | undefined;
        const organizationId =
          typeof profile["organization_id"] === "string" ? profile["organization_id"] : typeof org?.["id"] === "string" ? (org["id"] as string) : null;
        return { id, profile, organizationId };
      } catch (error) {
        if (error instanceof ApiError) return { id, profile: null, organizationId: null, profileError: error.message };
        throw error;
      }
    })().catch((error: unknown) => {
      this.#me = null;
      throw error;
    });
    return this.#me;
  }

  /**
   * Reads a model by id, slug or guid and checks that it belongs to the user
   * or the user's organization. Other customers' models are never returned.
   */
  async ownModel(idOrSlug: string): Promise<PlatformRecord> {
    const ref = idOrSlug.trim();
    if (ref === "" || ref.includes("/")) throw new ToolInputError("model must be a model id or slug");
    const [model, me] = await Promise.all([
      this.get<PlatformRecord>(`/api/v1/models/${encodeURIComponent(ref)}`, { embed: MODEL_EMBEDS }),
      this.me(),
    ]);
    const ownerId = (model["user"] as PlatformRecord | undefined)?.["id"] ?? model["user_id"];
    const orgId = (model["organization"] as PlatformRecord | undefined)?.["id"] ?? model["organization_id"];
    const own = ownerId === me.id || (me.organizationId !== null && orgId === me.organizationId);
    if (!own) {
      throw new ToolInputError(
        "This model is not in your account or your organization's; the tools only work with your own models.",
      );
    }
    return model;
  }

  /**
   * A short-lived Geometry Backend token for one or more models, cached in
   * memory. The token is bound to the `model_view_url` the Platform returns.
   */
  async backendToken(modelIds: readonly string[], scope: readonly string[]): Promise<BackendToken> {
    const ids = [...new Set(modelIds)].sort();
    const key = `${ids.join(",")}|${[...scope].sort().join(",")}`;
    const hit = this.#backendTokens.get(key);
    if (hit && this.#fresh(hit.expiresAt)) return hit;
    const body = ids.length === 1 ? { id: ids[0], scope: [...scope] } : { ids, scope: [...scope] };
    const data = await this.post<PlatformRecord>("/api/v1/tokens", body);
    const token = typeof data["access_token"] === "string" ? data["access_token"] : "";
    const modelViewUrl = typeof data["model_view_url"] === "string" ? data["model_view_url"].replace(/\/+$/, "") : "";
    if (token === "" || modelViewUrl === "") throw new ApiError(500, "POST", "/api/v1/tokens", "token response is missing access_token or model_view_url");
    this.#redactor.add(token);
    const guids = Array.isArray(data["guids"]) ? (data["guids"] as unknown[]).map(String) : typeof data["guid"] === "string" ? [data["guid"]] : [];
    const exp = jwtClaims(token).exp;
    const entry: BackendToken = { token, modelViewUrl, guids, expiresAt: typeof exp === "number" ? exp * 1000 : this.#now() + 15 * 60_000 };
    this.#backendTokens.set(key, entry);
    return entry;
  }

  dropBackendToken(token: BackendToken): void {
    for (const [key, value] of this.#backendTokens) if (value === token) this.#backendTokens.delete(key);
  }
}
