// Reuse of Geometry Backend sessions across calls (M1 plan, D24).
//
// Only `compute` and `export` open sessions. A session costs no credits in API use (requests and
// computation time do), but opening one loads the model on a backend, so consecutive calls on
// the same model (an approved batch) reuse one session. A session is closed after it was idle
// for `idleMs`, when the call that used it failed, before its token or the backend's one-hour
// session lifetime runs out, and when the server shuts down. Calls on the same model run one at a
// time. `idleMs` 0 closes every session right after its call (no reuse).

import type { BackendClient } from "./backend.ts";
import { TOKEN_EXPIRY_MARGIN_S } from "./config.ts";
import { KeyedQueue } from "./local/queue.ts";
import { closeSession, sessionIdOf } from "./session.ts";
import type { OpenSession } from "./session.ts";

/** How long an idle session stays open for the next call of a batch. */
export const SESSION_IDLE_MS = 120_000;

/** The backend closes a session after one hour at the latest; stop reusing it well before. */
const MAX_SESSION_AGE_MS = 45 * 60_000;

export interface SessionTarget {
  readonly client: BackendClient;
  readonly guid: string;
  /** When the backend token the client holds expires (ms since epoch). */
  readonly tokenExpiresAt: number;
}

interface Entry {
  readonly session: OpenSession;
  readonly openedAt: number;
  readonly tokenExpiresAt: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

export class SessionPool {
  readonly #entries = new Map<string, Entry>();
  readonly #queue = new KeyedQueue();
  readonly #now: () => number;
  readonly #idleMs: number;

  constructor(now: () => number, idleMs: number) {
    this.#now = now;
    this.#idleMs = idleMs;
  }

  /** Number of open sessions (tests). */
  get size(): number {
    return this.#entries.size;
  }

  /**
   * Runs `fn` with a session of the model behind `key`: a reused one when it is still usable,
   * otherwise one opened through `target()`. `key` must name the model and the token scope.
   */
  use<T>(key: string, target: () => Promise<SessionTarget>, fn: (session: OpenSession) => Promise<T>): Promise<T> {
    return this.#queue.run(key, async () => {
      let entry = this.#entries.get(key);
      if (entry !== undefined && !this.#usable(entry)) {
        await this.#drop(key, entry);
        entry = undefined;
      }
      if (entry === undefined) {
        const { client, guid, tokenExpiresAt } = await target();
        const response = await client.call("POST", `/api/v2/model/${encodeURIComponent(guid)}/session`);
        entry = { session: { client, sessionId: sessionIdOf(response), response }, openedAt: this.#now(), tokenExpiresAt, timer: undefined };
        this.#entries.set(key, entry);
      }
      if (entry.timer !== undefined) clearTimeout(entry.timer);
      entry.timer = undefined;
      const current = entry;
      try {
        const result = await fn(current.session);
        if (this.#idleMs <= 0) await this.#drop(key, current);
        else this.#schedule(key, current);
        return result;
      } catch (error) {
        await this.#drop(key, current);
        throw error;
      }
    });
  }

  /** Closes every open session (server shutdown). */
  async closeAll(): Promise<void> {
    await Promise.all([...this.#entries].map(([key, entry]) => this.#drop(key, entry)));
  }

  #usable(entry: Entry): boolean {
    const now = this.#now();
    return entry.tokenExpiresAt - TOKEN_EXPIRY_MARGIN_S * 1000 > now && now - entry.openedAt < MAX_SESSION_AGE_MS;
  }

  #schedule(key: string, entry: Entry): void {
    entry.timer = setTimeout(() => {
      void this.#queue.run(key, async () => {
        if (this.#entries.get(key) === entry) await this.#drop(key, entry);
      });
    }, this.#idleMs);
    // An idle session never keeps the process alive; shutdown closes it.
    entry.timer.unref?.();
  }

  async #drop(key: string, entry: Entry): Promise<void> {
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    entry.timer = undefined;
    if (this.#entries.get(key) === entry) this.#entries.delete(key);
    await closeSession(entry.session);
  }
}
