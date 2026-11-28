// Codex routing evals: `node tools/evals/src/codex.ts [options]` (npm run eval:codex).
//
// Each run uses an isolated CODEX_HOME (a temporary directory) so the
// developer's own Codex configuration, plugins and history are not touched:
//   1. copy only ~/.codex/auth.json into it when that file exists (file-based
//      login); its contents are never read, printed or logged. With a login
//      kept in the system keychain, set CODEX_API_KEY instead. With
//      `--provider openrouter`, write that provider into its config.toml
//      instead; the key stays in OPENROUTER_API_KEY (see codex-provider.ts);
//   2. `codex plugin marketplace add <repo>` and `codex plugin add shapediver@shapediver`;
//   3. per case and run: `codex exec --json` in an empty working directory,
//      read-only sandbox, ephemeral session; the skill used is read from the
//      event stream (see codex-events.ts);
//   4. delete the temporary directory (unless --keep-temp).

import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { PLUGIN_DIR, REPO_ROOT } from "../../build/src/paths.ts";
import { filterCases, isCorrect, loadCases, pluginSkills } from "./cases.ts";
import { COMMON_USAGE, finish, makeTempDir, parseRunOptions, removeTempDir, runCli, withoutShapeDiverVariables } from "./cli-common.ts";
import { estimateCostUsd, parseCodexEvents, stopReason } from "./codex-events.ts";
import { providerConfigToml, providerFor } from "./codex-provider.ts";
import { type CaseOutcome, type OutcomeFields, outcomeFor, score, today } from "./score.ts";

const CLIENT = "codex";
const PLUGIN_ID = "shapediver@shapediver";
const RUN_TIMEOUT_MS = 300_000;

export function codex(args: readonly string[], options: SpawnSyncOptions): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("codex", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], ...options, env: withoutShapeDiverVariables(options.env ?? process.env) });
  if (result.error !== undefined && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    throw new Error("codex is not installed (https://developers.openai.com/codex/cli)");
  }
  return { status: result.status, stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? "") };
}

export async function main(argv: readonly string[]): Promise<number> {
  const options = parseRunOptions(argv);
  if (options.help) {
    console.log(`usage: npm run eval:codex -- [options]\n\n${COMMON_USAGE}\nCost: estimated from token usage at assumed list prices (see codex-events.ts).`);
    return 0;
  }
  if (options.baseline) console.error("codex: --baseline is not supported; running with the plugin only");
  if (options.concurrency !== undefined) throw new Error("--concurrency is for the Claude runner only");
  const provider = options.provider === undefined ? undefined : providerFor(options.provider);
  if (provider !== undefined && !process.env[provider.envKey]) {
    console.error(`codex: --provider ${provider.id} needs ${provider.envKey} in your environment (never on the command line)`);
    return 2;
  }
  const known = pluginSkills(join(REPO_ROOT, PLUGIN_DIR));
  const loadOptions: Parameters<typeof loadCases>[0] = { root: REPO_ROOT, source: options.source, warn: (message) => console.error(message) };
  if (options.casesFile !== undefined) loadOptions.routingFile = options.casesFile;
  const cases = filterCases(loadCases(loadOptions), options.casePattern, options.limit);
  if (cases.length === 0) {
    console.error("no cases selected");
    return 2;
  }

  const temp = makeTempDir("shapediver-codex-evals");
  try {
    const home = join(temp, "codex-home");
    mkdirSync(home);
    const env = { ...withoutShapeDiverVariables(process.env), CODEX_HOME: home };
    if (provider !== undefined) {
      writeFileSync(join(home, "config.toml"), providerConfigToml(provider, options.model));
      console.error(`codex: model provider ${provider.name}, model ${options.model ?? provider.defaultModel}`);
    } else {
      const auth = join(homedir(), ".codex", "auth.json");
      if (existsSync(auth)) copyFileSync(auth, join(home, "auth.json"));
      const login = codex(["login", "status"], { env });
      if ((login.status !== 0 || /not logged in/i.test(login.stdout + login.stderr)) && process.env.CODEX_API_KEY === undefined) {
        console.error(
          "codex: not logged in inside the isolated CODEX_HOME. Log in with file-based credentials " +
            "(~/.codex/auth.json, copied for the run), set CODEX_API_KEY in your environment, or use --provider openrouter.",
        );
        return 2;
      }
    }
    const added = codex(["plugin", "marketplace", "add", REPO_ROOT], { env });
    if (added.status !== 0) throw new Error(`codex plugin marketplace add failed: ${added.stderr.trim()}`);
    const installed = codex(["plugin", "add", PLUGIN_ID], { env });
    if (installed.status !== 0) throw new Error(`codex plugin add ${PLUGIN_ID} failed: ${installed.stderr.trim()}`);

    const eventsDir = join(temp, "events");
    mkdirSync(eventsDir);
    let costUsd = 0;
    let partialReason: string | undefined;
    const outcomes: CaseOutcome[] = [];
    console.error(`codex: ${cases.length} case(s), ${options.runs} run(s) each, cost cap $${options.maxCostUsd} (estimated)`);
    for (const routingCase of cases) {
      const fields: OutcomeFields = { requested: options.runs, trials: 0, correct: 0, used: [] };
      const errors: string[] = [];
      for (let run = 1; run <= options.runs && partialReason === undefined; run += 1) {
        if (costUsd >= options.maxCostUsd) {
          partialReason = "cost_ceiling";
          break;
        }
        const work = join(temp, "work", `${routingCase.id}-${run}`);
        mkdirSync(work, { recursive: true });
        const args = ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "--cd", work];
        if (options.model !== undefined) args.push("--model", options.model);
        args.push(routingCase.query);
        const result = codex(args, { env, cwd: work, timeout: RUN_TIMEOUT_MS });
        writeFileSync(join(eventsDir, `${routingCase.id}-${run}.jsonl`), result.stdout);
        const parsed = parseCodexEvents(result.stdout, known);
        costUsd += estimateCostUsd(parsed.usage);
        if (parsed.error === undefined && result.status !== 0) parsed.error = `codex exec exited with ${result.status ?? "a signal (timeout?)"}`;
        if (parsed.error !== undefined) {
          errors.push(parsed.error);
          partialReason = stopReason(parsed.error);
          continue;
        }
        fields.trials += 1;
        if (isCorrect(routingCase.expect, parsed.used, known)) fields.correct += 1;
        for (const skill of parsed.used) if (!fields.used?.includes(skill)) fields.used?.push(skill);
      }
      if (errors.length > 0) fields.error = [...new Set(errors)].join("; ");
      else if (fields.trials === 0) fields.error = "not run";
      outcomes.push(outcomeFor(routingCase, fields));
      console.error(`  ${routingCase.id}: ${fields.correct}/${fields.trials}${fields.used?.length ? ` (${fields.used.join(", ")})` : ""}`);
    }
    const scoreOptions: Parameters<typeof score>[1] = {
      client: CLIENT,
      date: today(),
      partial: partialReason !== undefined,
      costUsd,
      costEstimated: true,
    };
    if (partialReason !== undefined) scoreOptions.partialReason = partialReason;
    return finish(REPO_ROOT, score(outcomes, scoreOptions), options.json);
  } finally {
    removeTempDir(temp, options.keepTemp);
  }
}

if (import.meta.main) await runCli(main);
