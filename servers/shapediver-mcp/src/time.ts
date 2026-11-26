// Time helpers. All times are UTC.

export interface Period {
  /** Inclusive start. */
  readonly from: Date;
  /** Exclusive end. */
  readonly to: Date;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parses an input time. A plain day (`YYYY-MM-DD`) is that day's start in UTC;
 * with `endOfDay`, a plain day means the start of the next day, so `to` days
 * are inclusive. Other values must be ISO 8601 date-times; a date-time without
 * a zone is read as UTC.
 */
export function parseTime(value: string, endOfDay = false): Date {
  const v = value.trim();
  if (DAY_RE.test(v)) {
    const d = new Date(`${v}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new RangeError(`invalid date: ${value}`);
    return endOfDay ? new Date(d.getTime() + 86_400_000) : d;
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(v)) throw new RangeError(`invalid date or date-time: ${value} (use YYYY-MM-DD or ISO 8601)`);
  const withZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(v) ? v : `${v}Z`;
  const d = new Date(withZone);
  if (Number.isNaN(d.getTime())) throw new RangeError(`invalid date-time: ${value}`);
  return d;
}

export function parsePeriod(from: string, to: string): Period {
  const period = { from: parseTime(from), to: parseTime(to, true) };
  if (period.to.getTime() <= period.from.getTime()) throw new RangeError("`to` must be after `from`");
  return period;
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, "0");
}

/** 17-digit Geometry Backend timestamp YYYYMMDDhhmmssSSS. */
export function toSdTimestamp(date: Date): string {
  return (
    pad(date.getUTCFullYear(), 4) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    pad(date.getUTCMilliseconds(), 3)
  );
}

/** Parses a Geometry Backend timestamp (YYYYMMDDhhmmss[SSS]) into epoch milliseconds, or NaN. */
export function sdTimestampToMs(value: string | number): number {
  const s = String(value);
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{0,3})$/.exec(s);
  if (!m) return Number.NaN;
  const ms = Number((m[7] ?? "").padEnd(3, "0"));
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]), ms);
}

/** Credit-metrics timestamp for a granularity: YYYYMM, YYYYMMDD or YYYYMMDDhh. */
export function creditTimestamp(date: Date, granularity: "hour" | "day" | "month"): string {
  const full = toSdTimestamp(date);
  return granularity === "month" ? full.slice(0, 6) : granularity === "day" ? full.slice(0, 8) : full.slice(0, 10);
}

export function isoFromSd(value: string | number): string | null {
  const ms = sdTimestampToMs(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function isoFromUnixSeconds(value: unknown): string | null {
  return typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000).toISOString() : null;
}
