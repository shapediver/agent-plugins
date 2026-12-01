// File listing helpers shared by the checks.

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

const WALK_SKIP = new Set([".git", "node_modules"]);

/**
 * Repository files as POSIX paths relative to `root`. Inside a git work tree
 * whose top level is `root`, this is every tracked or untracked file that git
 * does not ignore (so `.gitignore` and `.git/info/exclude` apply). Elsewhere,
 * such as in test fixtures, it walks the folder and skips `.git` and
 * `node_modules`.
 */
export function listRepoFiles(root: string): string[] {
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8" });
  if (top.status === 0 && samePath(top.stdout.trim(), root)) {
    const listed = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`);
    const files = listed.stdout.split("\0").filter((file) => file !== "" && existsSync(join(root, file)));
    return [...new Set(files)].sort();
  }
  return walkFiles(root).sort();
}

/** Every non-directory entry below `dir` (symlinks are not followed), relative POSIX paths. */
export function walkFiles(dir: string, skip: ReadonlySet<string> = WALK_SKIP): string[] {
  const files: string[] = [];
  const visit = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const full = join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else files.push(toPosix(relative(dir, full)));
    }
  };
  if (existsSync(dir)) visit(dir);
  return files;
}

export function toPosix(path: string): string {
  return sep === "/" ? path : path.split(sep).join("/");
}

/** True when `child` equals `parent` or lies below it. Both must be absolute and normalized. */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function samePath(a: string, b: string): boolean {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return false;
  }
}

export function isSymlink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}
