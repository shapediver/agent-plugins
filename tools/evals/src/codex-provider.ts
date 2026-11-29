// Model providers for the Codex routing evals other than a ChatGPT or OpenAI login.
//
// `npm run eval:codex -- --provider openrouter` writes the provider into the isolated
// CODEX_HOME's config.toml. Codex reads the key from the environment variable named by
// `env_key` at request time; the key is never written to a file, passed as an argument
// or printed. Start the run with the variable set in your own shell, for example from a
// password manager: `op run --env-file <file with an op:// reference> -- npm run eval:codex ...`.

export interface CodexProvider {
  /** Value of `--provider` and the key under [model_providers]. */
  id: string;
  name: string;
  baseUrl: string;
  /** Environment variable that holds the API key. */
  envKey: string;
  /** Model used when `--model` is not given: the provider's name for Codex's default model family. */
  defaultModel: string;
  wireApi: "responses";
}

export const PROVIDERS: ReadonlyMap<string, CodexProvider> = new Map([
  [
    "openrouter",
    {
      id: "openrouter",
      name: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
      envKey: "OPENROUTER_API_KEY",
      defaultModel: "openai/gpt-6.1-sol",
      wireApi: "responses",
    },
  ],
]);

export function providerFor(id: string): CodexProvider {
  const provider = PROVIDERS.get(id);
  if (provider === undefined) throw new Error(`--provider must be one of ${[...PROVIDERS.keys()].join(", ")}, got ${id}`);
  return provider;
}

/** config.toml for the isolated CODEX_HOME. Holds the variable's name, never its value. */
export function providerConfigToml(provider: CodexProvider, model: string = provider.defaultModel): string {
  return [
    `model_provider = ${JSON.stringify(provider.id)}`,
    `model = ${JSON.stringify(model)}`,
    "",
    `[model_providers.${provider.id}]`,
    `name = ${JSON.stringify(provider.name)}`,
    `base_url = ${JSON.stringify(provider.baseUrl)}`,
    `env_key = ${JSON.stringify(provider.envKey)}`,
    `wire_api = ${JSON.stringify(provider.wireApi)}`,
    "",
  ].join("\n");
}
