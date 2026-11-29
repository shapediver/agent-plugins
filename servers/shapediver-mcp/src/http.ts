// One small typed JSON-over-fetch client for the Platform API, the Geometry
// Backend and local compute. Every request passes the egress guard, and a
// credential is only attached when the URL's origin is the origin the
// credential belongs to (credential boundaries).

import { LIMITS, TIMEOUTS, USER_AGENT } from "./config.ts";
import { assertAllowedEndpoint, assertAllowedUrl, EgressError } from "./egress.ts";
import type { EgressPolicy, Service } from "./egress.ts";
import type { Redactor } from "./redact.ts";

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** A bearer credential bound to the one origin it may be sent to. */
export interface BoundCredential {
  readonly token: string;
  readonly origin: string;
}

export type QueryValue = string | number | boolean | undefined | null | readonly string[];

export interface RequestOptions {
  readonly service: Service;
  readonly method: "GET" | "POST" | "PUT";
  readonly url: string;
  readonly query?: Readonly<Record<string, QueryValue>>;
  readonly body?: unknown;
  readonly auth?: BoundCredential;
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly retries?: number;
}

const RETRY_STATUS = new Set([429, 502, 503, 504]);

export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly status: number;
  readonly path: string;
  readonly detail: string;
  constructor(status: number, method: string, path: string, detail: string) {
    super(`HTTP ${status} for ${method} ${path}${detail ? `: ${detail}` : ""}`);
    this.status = status;
    this.path = path;
    this.detail = detail;
  }

  /** True when the Platform rejected the call because the key lacks a scope (sent as 401 or 403). */
  get missingScope(): boolean {
    return /missing one of the following scopes/i.test(this.detail);
  }

  get hint(): string {
    if (this.missingScope) return "The access key lacks the scope named above; create a key with that scope in the dashboard.";
    if (this.status === 401) return "Authentication failed: the access key may be invalid, expired or revoked.";
    if (this.status === 403) return "Permission denied: the access key may lack a scope, or the account has no permission on this resource.";
    if (this.status === 404) return "Not found: check the id or slug; the model may have been deleted or its slug moved to a new upload.";
    if (this.status === 500) return "Server error on the ShapeDiver side. For a log or analytics query, a shorter period or a smaller page may help; otherwise do not repeat the same request, and report the error if it persists.";
    return "";
  }
}

/** Best-effort error message from the envelopes the ShapeDiver APIs use. */
export function errorDetail(body: unknown): string {
  if (body !== null && typeof body === "object") {
    const b = body as Record<string, unknown>;
    const err = b["error"];
    if (err !== null && typeof err === "object") {
      const e = err as Record<string, unknown>;
      return [e["message"], e["description"], e["code"] !== undefined ? `code ${String(e["code"])}` : undefined]
        .filter((p) => p !== undefined && p !== null && p !== "")
        .map(String)
        .join(" - ");
    }
    if (typeof err === "string") {
      return [err, b["error_description"], b["message"], b["desc"]]
        .filter((p) => p !== undefined && p !== null && p !== "")
        .map(String)
        .join(" - ");
    }
    if (typeof b["message"] === "string") return b["message"];
    return JSON.stringify(body);
  }
  return typeof body === "string" ? body : "";
}

/** Longest error detail kept, cut only after redaction (review X02). */
const MAX_ERROR_DETAIL = 300;

/** Reads a response body as text, refusing bodies over `max` bytes (review X05). */
export async function readLimited(response: Response, max: number): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > max) {
    await response.body?.cancel().catch(() => undefined);
    throw new RangeError(`response of ${declared} bytes exceeds the ${max}-byte limit`);
  }
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new RangeError(`response exceeds the ${max}-byte limit`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function encodeQuery(query: Readonly<Record<string, QueryValue>> | undefined): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) params.append(key, value.join(","));
    else params.append(key, String(value));
  }
  const qs = params.toString();
  return qs === "" ? "" : `?${qs}`;
}

/**
 * JSON.parse that keeps integers with 16 or more digits as strings. The
 * computation log's 17-digit timestamps (YYYYMMDDhhmmssSSS) exceed 2^53 and
 * would lose their milliseconds as numbers.
 */
export function parseJsonKeepingLongInts(text: string): unknown {
  return JSON.parse(text.replace(/([:,[]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"'));
}

export class HttpClient {
  readonly #fetch: FetchLike;
  readonly #policy: EgressPolicy;
  readonly #redactor: Redactor;
  readonly #sleep: (ms: number) => Promise<void>;

  constructor(fetchImpl: FetchLike, policy: EgressPolicy, redactor: Redactor, sleep?: (ms: number) => Promise<void>) {
    this.#fetch = fetchImpl;
    this.#policy = policy;
    this.#redactor = redactor;
    this.#sleep = sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  get policy(): EgressPolicy {
    return this.#policy;
  }

  /** Sends one request and returns the parsed JSON body ({} when empty). */
  async json<T = unknown>(options: RequestOptions): Promise<T> {
    const { service, method } = options;
    const url = assertAllowedUrl(this.#policy, service, options.url + encodeQuery(options.query));
    assertAllowedEndpoint(service, method, url, options.body);

    const headers: Record<string, string> = { Accept: "application/json", ...options.headers };
    // Browsers set this; Node's fetch does not, and the APIs log it.
    headers["User-Agent"] = USER_AGENT;
    if (options.auth) {
      if (url.origin !== options.auth.origin) {
        throw new EgressError(`credential boundary: a token for ${options.auth.origin} may not be sent to ${url.origin}`);
      }
      headers["Authorization"] = `Bearer ${options.auth.token}`;
    }
    let payload: string | undefined;
    if (options.body !== undefined) {
      payload = JSON.stringify(options.body);
      headers["Content-Type"] = "application/json";
    }

    const retries = options.retries ?? 2;
    // Paths can hold a local compute ticket; never surface them unredacted.
    const path = this.#redactor.redact(url.pathname);
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await this.#fetch(url.toString(), {
          method,
          headers,
          body: payload,
          redirect: "error",
          signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUTS.request),
        });
      } catch (error) {
        if (attempt < retries && !(error instanceof EgressError) && !isTimeout(error)) {
          await this.#sleep(500 * 2 ** attempt);
          continue;
        }
        const reason = isTimeout(error) ? "request timed out" : `network error: ${errorMessage(error)}`;
        throw new ApiError(0, method, path, this.#redactor.redact(reason));
      }
      if (RETRY_STATUS.has(response.status) && attempt < retries) {
        await response.body?.cancel().catch(() => undefined);
        await this.#sleep(500 * 2 ** attempt);
        continue;
      }
      let text: string;
      try {
        text = await readLimited(response, LIMITS.maxResponseBytes);
      } catch (error) {
        throw new ApiError(response.status, method, path, this.#redactor.redact(errorMessage(error)));
      }
      let parsed: unknown = {};
      if (text.trim() !== "") {
        try {
          parsed = service === "platform" ? JSON.parse(text) : parseJsonKeepingLongInts(text);
        } catch {
          parsed = text;
        }
      }
      if (!response.ok) {
        throw new ApiError(response.status, method, path, this.#redactor.redact(errorDetail(parsed)).slice(0, MAX_ERROR_DETAIL));
      }
      return parsed as T;
    }
  }
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
