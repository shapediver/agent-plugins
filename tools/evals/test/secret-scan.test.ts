import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { claudeDefaultPaths, FRAGMENT_LENGTH, filesBelow, fragmentsOf, scanFile } from "../src/secret-scan.ts";

// Synthetic values only.
const KEY = { id: "0f1e2d3c-4b5a-4968-8776-655443322110", secret: "synthetic-secret-for-scan-tests-0123456789" };

function dir(): string {
  return mkdtempSync(join(tmpdir(), "sd-scan-"));
}

test("fragments are every 8-character piece, or the whole short value", () => {
  assert.equal(fragmentsOf("abcdefghij").size, 3);
  assert.deepEqual([...fragmentsOf("short")], ["short"]);
  assert.equal(fragmentsOf("  ").size, 0);
  assert.equal(FRAGMENT_LENGTH, 8);
});

test("finds a piece of the secret and of the key ID, with line numbers, and nothing in clean files", async () => {
  const d = dir();
  try {
    writeFileSync(join(d, "a.log"), `line one\nline two has ${KEY.secret.slice(10, 22)} inside\nline three ${KEY.id.slice(0, 9)}\n`);
    writeFileSync(join(d, "clean.log"), "nothing here\n".repeat(100));
    const hits = await scanFile(join(d, "a.log"), KEY);
    const secret = hits.find((h) => h.part === "secret");
    const id = hits.find((h) => h.part === "id");
    assert.deepEqual(secret?.lines, [2]);
    assert.deepEqual(id?.lines, [3]);
    assert.deepEqual(await scanFile(join(d, "clean.log"), KEY), []);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a piece that straddles the 1 MiB read boundary is found once, on the right line", async () => {
  const d = dir();
  try {
    const before = `${"x".repeat(99)}\n`.repeat(10485) + "y".repeat((1 << 20) - 10485 * 100 - 4);
    const file = join(d, "big.log");
    writeFileSync(file, `${before}${KEY.secret.slice(0, 12)}\nend\n`);
    const hits = await scanFile(file, KEY);
    assert.equal(hits.length, 1);
    assert.equal(hits[0]?.part, "secret");
    assert.equal(hits[0]?.count, 1);
    assert.deepEqual(hits[0]?.lines, [10486]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("walks folders but does not follow symbolic links", () => {
  const d = dir();
  try {
    mkdirSync(join(d, "sub"));
    writeFileSync(join(d, "sub", "x.jsonl"), "x");
    symlinkSync(join(d, "sub"), join(d, "link"));
    assert.deepEqual(filesBelow([d]), [join(d, "sub", "x.jsonl")]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("default paths cover Claude Code transcripts and Claude Desktop logs per OS", () => {
  assert.deepEqual(claudeDefaultPaths("darwin", "/h"), ["/h/.claude/projects", "/h/Library/Logs/Claude"]);
  assert.ok(claudeDefaultPaths("win32", "C:/h", { APPDATA: "C:/h/AppData/Roaming" }).some((p) => p.includes("Claude") && p.includes("logs")));
});

test("the CLI reads the key from stdin, never prints it, and exits 1 on a match", () => {
  const d = dir();
  try {
    writeFileSync(join(d, "t.jsonl"), `{"text":"${KEY.secret}"}\n`);
    const script = fileURLToPath(new URL("../src/secret-scan.ts", import.meta.url));
    const run = spawnSync(process.execPath, [script, "--stdin", d], { input: `${KEY.id}\n${KEY.secret}\n`, encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stdout, /MATCH secret: .*t\.jsonl \(1x, longest 42 chars, lines 1\)/);
    for (const piece of fragmentsOf(KEY.secret)) assert.ok(!run.stdout.includes(piece) && !run.stderr.includes(piece));
    const clean = spawnSync(process.execPath, [script, "--stdin", join(d, "missing")], { input: `${KEY.id}\n${KEY.secret}\n`, encoding: "utf8" });
    assert.equal(clean.status, 0);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a short key-ID piece is a likely chance match; a long one or any secret piece fails", async () => {
  const { isLeak } = await import("../src/secret-scan.ts");
  const d = dir();
  try {
    writeFileSync(join(d, "short.log"), `hash ${KEY.id.slice(0, 8)}zz\n`);
    writeFileSync(join(d, "long.log"), `id ${KEY.id.slice(0, 14)}\n`);
    const [short] = await scanFile(join(d, "short.log"), KEY);
    const [long] = await scanFile(join(d, "long.log"), KEY);
    assert.equal(short?.longest, 8);
    assert.equal(isLeak(short!), false);
    assert.equal(long?.longest, 14);
    assert.equal(isLeak(long!), true);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
