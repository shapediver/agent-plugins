import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRunOptions } from "../src/cli-common.ts";
import { main } from "../src/codex.ts";
import { providerConfigToml, providerFor } from "../src/codex-provider.ts";

test("the OpenRouter provider config names the key's variable, not a value", () => {
  const toml = providerConfigToml(providerFor("openrouter"));
  assert.equal(
    toml,
    [
      'model_provider = "openrouter"',
      'model = "openai/gpt-6.1-sol"',
      "",
      "[model_providers.openrouter]",
      'name = "OpenRouter"',
      'base_url = "https://openrouter.ai/api/v1"',
      'env_key = "OPENROUTER_API_KEY"',
      'wire_api = "responses"',
      "",
    ].join("\n"),
  );
  assert.match(providerConfigToml(providerFor("openrouter"), "openai/gpt-6.2-sol"), /^model = "openai\/gpt-6.2-sol"$/m);
});

test("an unknown provider is a usage error", () => {
  assert.throws(() => providerFor("nope"), /--provider must be one of openrouter, got nope/);
  assert.equal(parseRunOptions(["--provider", "openrouter"]).provider, "openrouter");
});

test("--provider openrouter without OPENROUTER_API_KEY stops before starting Codex", async () => {
  const saved = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args.join(" "));
  try {
    assert.equal(await main(["--provider", "openrouter", "--limit", "1"]), 2);
  } finally {
    console.error = original;
    if (saved !== undefined) process.env.OPENROUTER_API_KEY = saved;
  }
  assert.deepEqual(errors, ["codex: --provider openrouter needs OPENROUTER_API_KEY in your environment (never on the command line)"]);
});
