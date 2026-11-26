// Structured, size-limited and redacted tool results.

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { LIMITS } from "./config.ts";
import { EgressError } from "./egress.ts";
import { ApiError, errorMessage } from "./http.ts";
import type { Redactor } from "./redact.ts";

export type Json = Record<string, unknown>;

export interface ToolOutcome {
  readonly data: Json;
  readonly isError?: boolean;
}

export const SETUP_SKILL = "shapediver-setup";

/** Why account tools cannot run. */
export type NotConnectedReason = "credentials_absent" | "oauth_client_not_configured";

const NOT_CONNECTED_MESSAGE =
  "The ShapeDiver account is not connected. Claude Code and Claude Desktop connect with a ShapeDiver access key " +
  "entered in the client's own secure prompt (the plugin's settings dialog), never in the chat. Other clients get " +
  "account access with browser sign-in in a later release; until then skills, code and local compute work without " +
  `an account. The ${SETUP_SKILL} skill explains the steps for the client in use.`;

export function notConnected(reason: NotConnectedReason): ToolOutcome {
  const detail =
    reason === "credentials_absent"
      ? "No access key is configured for this server."
      : "not connected: OAuth client not configured. This build of the server has no registered OAuth client id, so it cannot sign in with an access key yet.";
  return {
    data: {
      connected: false,
      reason,
      detail,
      message: NOT_CONNECTED_MESSAGE,
      setup_skill: SETUP_SKILL,
    },
  };
}

export class ToolInputError extends Error {
  override readonly name = "ToolInputError";
}

/** Turns any thrown error into a structured, redacted error outcome. */
export function errorOutcome(error: unknown): ToolOutcome {
  if (error instanceof ApiError) {
    return {
      isError: true,
      data: { error: { kind: "api", status: error.status, message: error.message, hint: error.hint || undefined } },
    };
  }
  if (error instanceof EgressError) {
    return { isError: true, data: { error: { kind: "blocked", message: error.message } } };
  }
  if (error instanceof ToolInputError || error instanceof RangeError) {
    return { isError: true, data: { error: { kind: "input", message: error.message } } };
  }
  if (error instanceof z.ZodError) {
    const issues = error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return { isError: true, data: { error: { kind: "input", message: `invalid input: ${issues}` } } };
  }
  return { isError: true, data: { error: { kind: "internal", message: errorMessage(error) } } };
}

/** Cuts user-authored text (names, descriptions, messages) and marks the cut. */
export function text(value: unknown, max: number = LIMITS.maxText): string | null {
  if (value === undefined || value === null) return null;
  const s = typeof value === "string" ? value : JSON.stringify(value);
  return s.length <= max ? s : `${s.slice(0, max)}…[truncated ${s.length - max} chars]`;
}

/** Caps a list and reports whether it was cut. */
export function capList<T>(items: readonly T[], max: number): { items: T[]; total: number; truncated: boolean } {
  return { items: items.slice(0, max), total: items.length, truncated: items.length > max };
}

/** Deep size limit: long strings are cut, long arrays sliced; returns the paths that were cut. */
export function limitDeep(value: unknown, path = "$", cut: string[] = []): { value: unknown; cut: string[] } {
  const visit = (v: unknown, p: string): unknown => {
    if (typeof v === "string") {
      if (v.length <= LIMITS.maxString) return v;
      cut.push(p);
      return `${v.slice(0, LIMITS.maxString)}…[truncated ${v.length - LIMITS.maxString} chars]`;
    }
    if (Array.isArray(v)) {
      if (v.length > LIMITS.maxArray) cut.push(`${p}[${LIMITS.maxArray}:${v.length}]`);
      return v.slice(0, LIMITS.maxArray).map((x, i) => visit(x, `${p}[${i}]`));
    }
    if (v !== null && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = visit(x, `${p}.${k}`);
      return out;
    }
    return v;
  };
  return { value: visit(value, path), cut };
}

/** Final pass for every tool result: limit, redact, and render as text plus structured content. */
export function toCallToolResult(outcome: ToolOutcome, redactor: Redactor): CallToolResult {
  const limited = limitDeep(outcome.data);
  const data = redactor.redactDeep(limited.value) as Json;
  if (limited.cut.length > 0) data["_truncated"] = limited.cut.slice(0, 20);
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
    ...(outcome.isError ? { isError: true } : {}),
  };
}
