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

/**
 * States the client timing itself, so the act skill that called the tool can answer without
 * reading another skill (M1 plan, D3). The setup skill is named only for when the user asks
 * how to connect; loading it for every "not connected" answer is what broke Codex routing
 * case 001 in M0.
 */
const NOT_CONNECTED_MESSAGE =
  "The ShapeDiver account is not connected in this client. Claude Code and Claude Desktop can connect now, with a " +
  "ShapeDiver access key entered only in the client's own secure prompt, never in the chat: in Claude Code the key dialog " +
  "that appears when the plugin is installed (`/plugin install` inside a session); in Claude Desktop the install dialog of " +
  "the ShapeDiver extension (.mcpb), after which the extension must be switched on under Settings > Customize > Connectors. " +
  "Other clients (ChatGPT, Codex, Antigravity, Vibe, Grok Build, Cowork, claude.ai) get account access later through " +
  "a browser sign-in; until then the skills and code written with them work without an account. Tell the user this in plain " +
  `words. Only if the user asks how to connect, use the ${SETUP_SKILL} skill for the steps.`;

export function notConnected(reason: NotConnectedReason): ToolOutcome {
  const detail =
    reason === "credentials_absent"
      ? "No access key is configured for this server."
      : "not connected: OAuth client not configured. This build of the server has no Platform API client id, so it cannot sign in with an access key.";
  return {
    data: {
      connected: false,
      reason,
      detail,
      message: NOT_CONNECTED_MESSAGE,
      setup_skill_if_user_asks_how_to_connect: SETUP_SKILL,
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

/**
 * Cuts user-authored text (names, descriptions, messages) and marks the cut. The marker
 * lets the redactor remove the start of a registered secret that the cut split (X02).
 */
export function text(value: unknown, max: number = LIMITS.maxText): string | null {
  if (value === undefined || value === null) return null;
  const s = typeof value === "string" ? value : JSON.stringify(value);
  return s.length <= max ? s : `${s.slice(0, max)}…[truncated ${s.length - max} chars]`;
}

/** Caps a list and reports whether it was cut. */
export function capList<T>(items: readonly T[], max: number): { items: T[]; total: number; truncated: boolean } {
  return { items: items.slice(0, max), total: items.length, truncated: items.length > max };
}

/**
 * Deep size limit: long strings are cut, long arrays sliced, objects capped at
 * LIMITS.maxKeys fields and LIMITS.maxDepth levels; returns the paths that were cut.
 */
export function limitDeep(value: unknown, path = "$", cut: string[] = []): { value: unknown; cut: string[] } {
  const visit = (v: unknown, p: string, depth: number): unknown => {
    if (typeof v === "string") {
      if (v.length <= LIMITS.maxString) return v;
      cut.push(p);
      return `${v.slice(0, LIMITS.maxString)}…[truncated ${v.length - LIMITS.maxString} chars]`;
    }
    if (v !== null && typeof v === "object" && depth >= LIMITS.maxDepth) {
      cut.push(`${p} (depth)`);
      return "…[truncated: nested too deep]";
    }
    if (Array.isArray(v)) {
      if (v.length > LIMITS.maxArray) cut.push(`${p}[${LIMITS.maxArray}:${v.length}]`);
      return v.slice(0, LIMITS.maxArray).map((x, i) => visit(x, `${p}[${i}]`, depth + 1));
    }
    if (v !== null && typeof v === "object") {
      const entries = Object.entries(v).filter(([, x]) => x !== undefined);
      if (entries.length > LIMITS.maxKeys) cut.push(`${p}{${LIMITS.maxKeys}:${entries.length} fields}`);
      const out: Record<string, unknown> = {};
      for (const [k, x] of entries.slice(0, LIMITS.maxKeys)) out[k] = visit(x, `${p}.${k}`, depth + 1);
      return out;
    }
    return v;
  };
  return { value: visit(value, path, 0), cut };
}

/**
 * Final pass for every tool result: redact first (so no cut can split a secret, review X02),
 * then limit, then enforce the total size budget (review X05), and render as text plus
 * structured content.
 */
export function toCallToolResult(outcome: ToolOutcome, redactor: Redactor): CallToolResult {
  const redacted = redactor.redactDeep(outcome.data);
  const limited = limitDeep(redacted);
  let data = limited.value as Json;
  // Paths are built from already-redacted keys; redact again in case a cut produced a match.
  if (limited.cut.length > 0) data["_truncated"] = limited.cut.slice(0, 20).map((p) => redactor.redact(p));
  const bytes = Buffer.byteLength(JSON.stringify(data));
  if (bytes > LIMITS.maxResultBytes) {
    data = {
      result_too_large: true,
      bytes,
      limit_bytes: LIMITS.maxResultBytes,
      top_level_fields: Object.keys(data).slice(0, 50).map((k) => redactor.redact(k)),
      hint: "Narrow the request: fewer models, a shorter period or a smaller limit.",
    };
  }
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
    ...(outcome.isError ? { isError: true } : {}),
  };
}
