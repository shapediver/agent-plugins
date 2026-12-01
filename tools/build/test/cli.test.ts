import assert from "node:assert/strict";
import { test } from "node:test";
import { main } from "../src/cli.ts";

test("cli rejects an unknown command with exit code 2", async () => {
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args.join(" "));
  try {
    assert.equal(await main(["no-such-command"]), 2);
  } finally {
    console.error = original;
  }
  assert.match(errors.join("\n"), /usage: cli\.ts <command>/);
});
