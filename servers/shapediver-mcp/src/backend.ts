// Geometry Backend client (API v2), used for a model's backend system and for
// local compute. Every model lives on one backend system; its base URL is the
// model's `model_view_url`, which is validated before use.

import { assertAllowedUrl } from "./egress.ts";
import type { Service } from "./egress.ts";
import { ApiError } from "./http.ts";
import type { BoundCredential, HttpClient, QueryValue } from "./http.ts";
import { sdTimestampToMs, toSdTimestamp } from "./time.ts";
import type { Period } from "./time.ts";

export type BackendRecord = Record<string, unknown>;

/** Smallest page size the 500-retry goes down to. */
const MIN_PAGE = 5;

export class BackendClient {
  readonly #http: HttpClient;
  readonly #base: string;
  readonly #service: Exclude<Service, "platform">;
  readonly #credential: BoundCredential | undefined;

  /**
   * @param baseUrl the model's `model_view_url` (or a local compute origin);
   *   checked against the egress guard here.
   * @param credential a token bound to that origin, if any.
   */
  constructor(http: HttpClient, baseUrl: string, service: Exclude<Service, "platform">, credential?: BoundCredential) {
    const url = assertAllowedUrl(http.policy, service, baseUrl);
    this.#http = http;
    this.#base = url.origin + url.pathname.replace(/\/+$/, "");
    this.#service = service;
    this.#credential = credential;
  }

  get origin(): string {
    return new URL(this.#base).origin;
  }

  call<T = BackendRecord>(method: "GET" | "POST" | "PUT", path: string, query?: Record<string, QueryValue>, body?: unknown): Promise<T> {
    return this.#http.json<T>({
      service: this.#service,
      method,
      url: this.#base + path,
      query,
      body,
      auth: this.#credential,
    });
  }

  /**
   * Pages of a list endpoint that uses `pagination.next_offset`. A page that
   * fails with HTTP 500 (for example `SdDatabaseErrorGeneric` on busy models) is
   * retried with half the page size, down to 5.
   */
  async *pages(path: string, key: string, query: Record<string, QueryValue>): AsyncGenerator<BackendRecord[]> {
    const params: Record<string, QueryValue> = { ...query };
    for (;;) {
      let response: BackendRecord;
      try {
        response = await this.call("GET", path, params);
      } catch (error) {
        const limit = Number(params["limit"] ?? 100);
        if (error instanceof ApiError && error.status === 500 && limit > MIN_PAGE) {
          params["limit"] = Math.max(MIN_PAGE, Math.floor(limit / 2));
          continue;
        }
        throw error;
      }
      const items = response[key];
      yield Array.isArray(items) ? (items as BackendRecord[]) : [];
      const next = (response["pagination"] as { next_offset?: string | null } | undefined)?.next_offset;
      if (!next) return;
      params["offset"] = next;
    }
  }

  /**
   * Computation log records of a period. The log returns older records when
   * paging, so every record is also filtered by its timestamp here. Calls
   * `onRecords` per page with the records inside the period; stops after
   * `maxRecords` and reports whether it read everything.
   */
  async computations(
    guid: string,
    period: Period,
    filter: { type: string; status: string },
    maxRecords: number,
    onRecords: (records: BackendRecord[]) => void | Promise<void>,
  ): Promise<{ read: number; complete: boolean; dropped_outside_period: number }> {
    const query = {
      order: "asc",
      timestamp_from: toSdTimestamp(period.from),
      // The backend's timestamp_to is inclusive; the period's end is exclusive.
      timestamp_to: toSdTimestamp(new Date(period.to.getTime() - 1)),
      type: filter.type,
      status: filter.status,
      limit: 100,
      strict_limit: true,
    };
    let read = 0;
    let dropped = 0;
    for await (const page of this.pages(`/api/v2/model/${encodeURIComponent(guid)}/computations`, "computations", query)) {
      const inside = page.filter((r) => inPeriod(recordTimestamp(r), period));
      dropped += page.length - inside.length;
      const room = maxRecords - read;
      const take = inside.slice(0, room);
      read += take.length;
      if (take.length > 0) await onRecords(take);
      if (inside.length > room) return { read, complete: false, dropped_outside_period: dropped };
      // The log runs ascending: once a page lies wholly after the period, stop.
      if (page.length > 0 && page.every((r) => recordTimestampMs(r) >= period.to.getTime())) break;
    }
    return { read, complete: true, dropped_outside_period: dropped };
  }

  /** Session analytics whose open time lies in the period. */
  async sessions(guid: string, period: Period, maxItems: number): Promise<{ items: BackendRecord[]; complete: boolean }> {
    const query = {
      order: "asc",
      timestamp_from: toSdTimestamp(period.from),
      timestamp_to: toSdTimestamp(new Date(period.to.getTime() - 1)),
      limit: 100,
    };
    const items: BackendRecord[] = [];
    for await (const page of this.pages(`/api/v2/model/${encodeURIComponent(guid)}/sessions`, "sessions", query)) {
      items.push(...page);
      if (items.length >= maxItems) return { items: items.slice(0, maxItems), complete: false };
    }
    return { items, complete: true };
  }
}

/** The record's 17-digit timestamp as a string (prefers `timestamp_str`). */
export function recordTimestamp(record: BackendRecord): string {
  const s = record["timestamp_str"];
  if (typeof s === "string" && /^\d{14,17}$/.test(s)) return s;
  return String(record["timestamp"] ?? "");
}

export function recordTimestampMs(record: BackendRecord): number {
  return sdTimestampToMs(recordTimestamp(record));
}

export function inPeriod(sdTimestamp: string, period: Period): boolean {
  const ms = sdTimestampToMs(sdTimestamp);
  return !Number.isNaN(ms) && ms >= period.from.getTime() && ms < period.to.getTime();
}
