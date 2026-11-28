// `npm run secret-scan -- [options] <path>...`: after a manual or live run with a real
// ShapeDiver access key, checks transcripts and logs for any piece of that key (M1 plan, WP11;
// external review, "secret scan"). Reports which files and lines hold a match; never prints the
// key or the matched text.
//
// The key never comes from the command line or an environment variable:
//   - default: a prompt for the key ID and the secret, with echo off (a terminal is required);
//   - `--stdin`: two lines on standard input, for a pipe from a password manager;
//   - `--keychain-id <service>` / `--keychain-secret <service>` (macOS): generic-password items
//     read with `security find-generic-password -w`, which hands the value to this process only.
//
// A match is any substring of FRAGMENT_LENGTH characters of the key ID or the secret. Any piece
// of the secret fails the scan. Pieces of the key ID (a hex UUID) shorter than ID_CERTAIN_LENGTH
// occur by chance in large logs, so they are listed but do not fail it.

import { spawnSync } from "node:child_process";
import { createReadStream, lstatSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { runCli } from "./cli-common.ts";

/** Length of the pieces searched for (review: "any substring of 8 or more characters"). */
export const FRAGMENT_LENGTH = 8;

export interface KeyParts {
  readonly id: string;
  readonly secret: string;
}

export interface Hit {
  readonly file: string;
  /** Which value matched; the match itself is never kept. */
  readonly part: "id" | "secret";
  /** 1-based line numbers of the first matches (at most 5). */
  readonly lines: number[];
  readonly count: number;
  /** Longest matching run in characters (a whole key ID is its full length). */
  readonly longest: number;
}

/**
 * A run of the key ID shorter than this is listed as a likely chance match and does not fail
 * the scan: key IDs are hex UUIDs, and transcripts are full of hex hashes (a random UUID matched
 * 8 characters in 2.5 GB of real transcripts, 2026-11-28). Any piece of the secret fails.
 */
export const ID_CERTAIN_LENGTH = 12;

/** Whether a hit fails the scan. */
export function isLeak(hit: Hit): boolean {
  return hit.part === "secret" || hit.longest >= ID_CERTAIN_LENGTH;
}

/** Every substring of FRAGMENT_LENGTH characters (the whole value if it is shorter). */
export function fragmentsOf(value: string): Set<string> {
  const v = value.trim();
  if (v.length === 0) return new Set();
  if (v.length <= FRAGMENT_LENGTH) return new Set([v]);
  const out = new Set<string>();
  for (let i = 0; i + FRAGMENT_LENGTH <= v.length; i++) out.add(v.slice(i, i + FRAGMENT_LENGTH));
  return out;
}

interface Scanner {
  readonly part: "id" | "secret";
  readonly fragments: Set<string>;
  readonly length: number;
  /** First two character codes of every fragment, a cheap filter before slicing. */
  readonly prefixes: Set<number>;
}

function scanners(key: KeyParts): Scanner[] {
  const out: Scanner[] = [];
  for (const part of ["id", "secret"] as const) {
    const fragments = fragmentsOf(key[part]);
    if (fragments.size === 0) continue;
    const length = [...fragments][0]?.length ?? FRAGMENT_LENGTH;
    const prefixes = new Set([...fragments].map((f) => (f.charCodeAt(0) << 16) | f.charCodeAt(1)));
    out.push({ part, fragments, length, prefixes });
  }
  return out;
}

/** Scans one file as a stream (logs can be large), keeping an overlap between chunks. */
export async function scanFile(file: string, key: KeyParts): Promise<Hit[]> {
  const list = scanners(key);
  if (list.length === 0) return [];
  const overlap = Math.max(...list.map((s) => s.length)) - 1;
  const found = new Map<string, { lines: number[]; count: number; longest: number }>();
  let carry = "";
  let carryLine = 1;
  for await (const chunk of createReadStream(file, { encoding: "utf8", highWaterMark: 1 << 20 })) {
    const text = carry + (chunk as string);
    // Line number at each position, counted from the start of `text`.
    let line = carryLine;
    let lastLineAt = 0;
    const lineAt = (pos: number): number => {
      for (let i = lastLineAt; i < pos; i++) if (text.charCodeAt(i) === 10) line++;
      lastLineAt = pos;
      return line;
    };
    // Only windows that end in the new part of the text, so the overlap is not counted twice.
    const firstNew = Math.max(0, carry.length - overlap);
    for (const s of list) {
      const start = Math.max(firstNew, carry.length - s.length + 1);
      for (let i = start; i + s.length <= text.length; i++) {
        if (!s.prefixes.has((text.charCodeAt(i) << 16) | text.charCodeAt(i + 1))) continue;
        if (!s.fragments.has(text.slice(i, i + s.length))) continue;
        const entry = found.get(s.part) ?? { lines: [], count: 0, longest: 0 };
        entry.count++;
        const at = lineAt(i);
        if (entry.lines.length < 5 && entry.lines.at(-1) !== at) entry.lines.push(at);
        found.set(s.part, entry);
        // One hit per run: skip every following window that still matches (a whole key is one hit).
        let j = i;
        while (j + 1 + s.length <= text.length && s.fragments.has(text.slice(j + 1, j + 1 + s.length))) j++;
        entry.longest = Math.max(entry.longest, j - i + s.length);
        i = j + s.length - 1;
      }
      lastLineAt = 0;
      line = carryLine;
    }
    const keep = Math.min(overlap, text.length);
    // Advance the line counter past the part that is dropped.
    for (let i = 0; i < text.length - keep; i++) if (text.charCodeAt(i) === 10) carryLine++;
    carry = text.slice(text.length - keep);
  }
  return [...found].map(([part, v]) => ({ file, part: part as Hit["part"], lines: v.lines, count: v.count, longest: v.longest }));
}

/** Files below the given paths; symbolic links are not followed. */
export function filesBelow(paths: readonly string[]): string[] {
  const out: string[] = [];
  const visit = (path: string): void => {
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      return;
    }
    if (stat.isSymbolicLink()) return;
    if (stat.isFile()) out.push(path);
    else if (stat.isDirectory()) for (const name of readdirSync(path)) visit(join(path, name));
  };
  for (const path of paths) visit(path);
  return out.sort();
}

/** Where Claude Code and Claude Desktop keep transcripts and MCP logs on this OS. */
export function claudeDefaultPaths(platform: NodeJS.Platform = process.platform, home: string = homedir(), env: NodeJS.ProcessEnv = process.env): string[] {
  const paths = [join(home, ".claude", "projects")];
  if (platform === "darwin") paths.push(join(home, "Library", "Logs", "Claude"));
  if (platform === "win32" && env.APPDATA) paths.push(join(env.APPDATA, "Claude", "logs"));
  return paths;
}

function keychainValue(service: string): string {
  const run = spawnSync("security", ["find-generic-password", "-s", service, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  if (run.status !== 0) throw new Error(`no keychain item with service "${service}"`);
  return run.stdout.replace(/\r?\n$/, "");
}

/** Reads one line from the terminal with echo off. */
async function promptHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) throw new Error("no terminal for the prompt; use --stdin or --keychain-id/--keychain-secret");
  process.stderr.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return await new Promise<string>((resolve, reject) => {
    let value = "";
    const onData = (data: string): void => {
      for (const ch of data) {
        if (ch === "\r" || ch === "\n") {
          done();
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          done();
          reject(new Error("cancelled"));
          return;
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    const done = (): void => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write("\n");
    };
    stdin.on("data", onData);
  });
}

async function readStdinLines(): Promise<string[]> {
  let text = "";
  for await (const chunk of process.stdin) text += String(chunk);
  return text.split(/\r?\n/);
}

const USAGE = `Usage: npm run secret-scan -- [--claude-defaults] [--stdin | --keychain-id <service> --keychain-secret <service>] [path...]

Scans files for any ${FRAGMENT_LENGTH}-character piece of a ShapeDiver access key ID or secret.
The key is read from a hidden prompt (default), two lines on stdin (--stdin), or macOS
keychain items (--keychain-id, --keychain-secret); never from the command line.
--claude-defaults adds Claude Code transcripts and Claude Desktop logs for this OS.
Exit code 0: no match; 1: a match (look at the files listed); 2: usage error.`;

export async function main(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      "claude-defaults": { type: "boolean" },
      stdin: { type: "boolean" },
      "keychain-id": { type: "string" },
      "keychain-secret": { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const paths = [...positionals, ...(values["claude-defaults"] ? claudeDefaultPaths() : [])];
  if (paths.length === 0) {
    console.error(USAGE);
    return 2;
  }

  let key: KeyParts;
  if (values["keychain-id"] !== undefined || values["keychain-secret"] !== undefined) {
    if (values["keychain-id"] === undefined || values["keychain-secret"] === undefined) throw new Error("give both --keychain-id and --keychain-secret");
    key = { id: keychainValue(values["keychain-id"]), secret: keychainValue(values["keychain-secret"]) };
  } else if (values.stdin) {
    const [id = "", secret = ""] = await readStdinLines();
    key = { id, secret };
  } else {
    key = { id: await promptHidden("Access key ID (hidden): "), secret: await promptHidden("Access key secret (hidden): ") };
  }
  if (key.id.trim() === "" || key.secret.trim() === "") throw new Error("both the key ID and the secret are needed");

  const files = filesBelow(paths);
  const hits: Hit[] = [];
  for (const file of files) {
    try {
      hits.push(...(await scanFile(file, key)));
    } catch (error) {
      console.error(`skip ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  console.log(`scanned ${files.length} files below ${paths.length} path(s)`);
  for (const hit of hits) {
    const label = isLeak(hit) ? `MATCH ${hit.part === "secret" ? "secret" : "key ID"}` : "possible chance match, key ID";
    console.log(`${label}: ${hit.file} (${hit.count}x, longest ${hit.longest} chars, lines ${hit.lines.join(", ")})`);
  }
  const leaks = hits.filter(isLeak);
  if (hits.length === 0) console.log("no piece of the key found");
  else if (leaks.length === 0) console.log(`no leak: only short key-ID pieces (under ${ID_CERTAIN_LENGTH} chars), likely chance; look at them if in doubt`);
  return leaks.length === 0 ? 0 : 1;
}

if (import.meta.main) await runCli(main);
