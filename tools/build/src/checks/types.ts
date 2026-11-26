// Shared shape of every validator run by `npm run check`.

export interface CheckContext {
  /** Absolute path of the repository (or fixture) root. */
  readonly root: string;
}

export interface CheckResult {
  readonly name: string;
  /** Rule violations; any entry fails the check. */
  readonly errors: string[];
  /** Informational lines, such as skipped parts. */
  readonly notes: string[];
}

export type Check = (context: CheckContext) => Promise<CheckResult>;

export function result(name: string): CheckResult {
  return { name, errors: [], notes: [] };
}
