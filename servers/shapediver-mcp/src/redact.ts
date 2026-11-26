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
    /(["']?(?:access_token|refresh_token|id_token|token|ticket|backend_ticket|author_ticket|password|key_secret|client_secret|secret)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,&}]+)/gi,
    `$1"${REDACTED}"`,
  ],
  // Ticket path segments of the Geometry Backend (`/api/v2/ticket/<ticket>`).
  [/(\/api\/v2\/ticket\/)[^/?#\s"']+/gi, `$1${REDACTED}`],
];

/** Shortest registered secret; shorter values would redact ordinary text. */
const MIN_SECRET_LENGTH = 6;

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
    for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement);
    return out;
  }

  /** Redacts every string inside a JSON-like value (keys included). */
  redactDeep<T>(value: T): T {
    return walk(value, (s) => this.redact(s)) as T;
  }
}

function walk(value: unknown, fn: (s: string) => string): unknown {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) return value.map((v) => walk(v, fn));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[fn(k)] = walk(v, fn);
    return out;
  }
  return value;
}

/** Writes one redacted line to stderr (stdout belongs to the MCP transport). */
export function logLine(redactor: Redactor, message: string): void {
  process.stderr.write(`[shapediver-local] ${redactor.redact(message)}\n`);
}
