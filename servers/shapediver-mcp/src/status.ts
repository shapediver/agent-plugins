// `node index.mjs status`: one or two lines for a session-start hook. Never
// prints secrets, never fails (exit code 0), and gives up on the network after
// a short timeout.

import { TIMEOUTS } from "./config.ts";
import { ServerContext } from "./context.ts";
import type { ContextOptions } from "./context.ts";

export async function statusLines(options: ContextOptions, timeoutMs: number = TIMEOUTS.status): Promise<string[]> {
  const ctx = new ServerContext(options);
  const connection = ctx.connection();
  if (!connection.ok) {
    const reason = connection.outcome.data["reason"];
    if (reason === "credentials_absent") return ["ShapeDiver: not connected"];
    if (reason === "oauth_client_not_configured") return ["ShapeDiver: not connected (OAuth client not configured)"];
    return ["ShapeDiver: not connected (invalid SHAPEDIVER_PLATFORM_URL)"];
  }
  const platform = connection.platform;
  const deadline = ctx.now() + timeoutMs;
  try {
    const session = await withTimeout(platform.session(timeoutMs), timeoutMs);
    const expires = new Date(session.expiresAt).toISOString();
    let account = typeof session.claims.sub === "string" ? session.claims.sub : "unknown account";
    const left = deadline - ctx.now();
    if (left > 200 && typeof session.claims.sub === "string") {
      try {
        const profile = await withTimeout(
          platform.get<Record<string, unknown>>(`/api/v1/users/${encodeURIComponent(session.claims.sub)}`, undefined, left),
          left,
        );
        if (typeof profile["username"] === "string") account = profile["username"];
      } catch {
        // The account id is enough.
      }
    }
    return [ctx.redactor.redact(`ShapeDiver: connected as ${account}`), `ShapeDiver: session token expires ${expires}`];
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // A slow sign-in is not a missing connection: the account tools sign in again when first used.
    if (/timed out/i.test(reason)) {
      return [`ShapeDiver: connection not checked (the sign-in took longer than ${timeoutMs / 1000} s); the account tools sign in when first used`];
    }
    return [ctx.redactor.redact(`ShapeDiver: not connected (sign-in failed: ${reason})`.slice(0, 300))];
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), ms);
    timer.unref?.();
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}
