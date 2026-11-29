// Redaction of secrets before text reaches the model, stderr or a file name.
//
// Two layers: every secret the server handles (key id and secret, Platform
// tokens, Geometry Backend tokens, local compute tickets) is registered and
// replaced verbatim; patterns catch tokens the server never saw (Authorization
// headers, JWTs, ticket paths, secret-looking JSON fields and query params).

const REDACTED = "[redacted]";

const PATTERNS: ReadonlyArray<[RegExp, string]> = [
  // Authorization headers and bearer tokens.
  [/\b(authorization)(["']?\s*[:=]\s*["']?)(?:bearer\s+|basic\s+)?[^\s"',}]+/gi, `$1$2${REDACTED}`],
  [/\bbearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`],
  // JWTs (header.payload.signature, base64url).
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, REDACTED],
  // Secret-looking JSON or form fields.
  [
    /((?<![\w/.-])["']?(?:access_token|refresh_token|id_token|token|ticket|backend_ticket|author_ticket|password|key_secret|client_secret|secret)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,&}]+)/gi,
    `$1"${REDACTED}"`,
  ],
  // Ticket path segments of the Geometry Backend (`/api/v2/ticket/<ticket>`).
  [/(\/api\/v2\/ticket\/)[^/?#\s"']+/gi, `$1${REDACTED}`],
];

/** Shortest registered secret; shorter values would redact ordinary text. */
const MIN_SECRET_LENGTH = 6;

/** The marker every cut in this server leaves (`text()`, `limitDeep()`). */
export const CUT_MARKER = "…[truncated";

/**
 * Field names whose string or number values are credentials, whatever they look like
 * and whether or not the server registered them (review X03). Objects under such a name
 * are walked, not replaced, so metadata such as `whoami`'s `token: { scopes, expires_at }`
 * stays readable.
 */
export const SECRET_FIELD =
  /^(?:access_?token|refresh_?token|id_?token|token|tokens?_?(?:view|export|owner)(?:_?fallback)?|model_?token|ticket|backend_?ticket|author_?ticket|embedding_?ticket|password|passwd|key_?secret|access_?key_?secret|client_?secret|secret|api_?key|authorization|jwt|private_?key|signing_?secret|webhook_?secret)$/i;

export class Redactor {
  readonly #secrets = new Set<string>();

  /** Registers a value that must never appear in output. */
  add(secret: string | undefined | null): void {
    if (typeof secret === "string" && secret.length >= MIN_SECRET_LENGTH) this.#secrets.add(secret);
  }

  redact(text: string): string {
    let out = text;
    // Longest first so a secret that contains another is replaced whole.
    for (const secret of [...this.#secrets].sort((a, b) => b.length - a.length)) {
      out = out.split(secret).join(REDACTED);
    }
    out = this.#redactCutPrefixes(out);
    for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement);
    return out;
  }

  /**
   * A registered secret that a cut split leaves only its start in front of the cut marker
   * (review X02). Replaces any such start of at least MIN_SECRET_LENGTH characters.
   */
  #redactCutPrefixes(text: string): string {
    if (!text.includes(CUT_MARKER) || this.#secrets.size === 0) return text;
    let out = text;
    let from = 0;
    for (;;) {
      const at = out.indexOf(CUT_MARKER, from);
      if (at < 0) return out;
      let replaced = false;
      for (const secret of this.#secrets) {
        for (let k = Math.min(secret.length - 1, at); k >= MIN_SECRET_LENGTH; k--) {
          if (out.slice(at - k, at) === secret.slice(0, k)) {
            out = `${out.slice(0, at - k)}${REDACTED}${out.slice(at)}`;
            from = at - k + REDACTED.length + CUT_MARKER.length;
            replaced = true;
            break;
          }
        }
        if (replaced) break;
      }
      if (!replaced) from = at + CUT_MARKER.length;
    }
  }

  /**
   * Redacts every string inside a JSON-like value (keys included). Values under a
   * credential field name (SECRET_FIELD) are replaced whole, whatever their shape.
   */
  redactDeep<T>(value: T): T {
    return this.#walk(value) as T;
  }

  #walk(value: unknown): unknown {
    if (typeof value === "string") return this.redact(value);
    if (Array.isArray(value)) return value.map((v) => this.#walk(v));
    if (value !== null && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        const secretField = SECRET_FIELD.test(k) && (typeof v === "string" || typeof v === "number" || typeof v === "bigint");
        out[this.redact(k)] = secretField ? REDACTED : this.#walk(v);
      }
      return out;
    }
    return value;
  }
}

/** Writes one redacted line to stderr (stdout belongs to the MCP transport). */
export function logLine(redactor: Redactor, message: string): void {
  process.stderr.write(`[shapediver-local] ${redactor.redact(message)}\n`);
}
