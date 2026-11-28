// Antigravity routing evals: `node tools/evals/src/antigravity.ts [options]` (npm run eval:antigravity).
//
// agy keeps its login in the system keychain and its plugins under
// ~/.gemini/config/plugins; it has no setting for another config folder, and a
// temporary HOME loses the login (checked with agy 1.5.17). So the run uses the
// developer's own agy:
//   1. refuse to start when a plugin named shapediver is already installed, so
//      the developer's own install is never replaced or removed;
//   2. `agy plugin install <checkout>/plugins/shapediver`;
//   3. per case and run: `agy --output-format stream-json --mode plan --print=<query>`
//      in an empty working directory (plan mode: no edits); the skills used are
//      read from the event stream (see antigravity-events.ts);
//   4. `agy plugin uninstall shapediver`, also when a run fails, and delete the
//      temporary directory (unless --keep-temp).
// Each run is a conversation in the developer's agy history.

import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_DIR, REPO_ROOT } from "../../build/src/paths.ts";
import { parseAntigravityEvents } from "./antigravity-events.ts";
import { filterCases, isCorrect, loadCases, pluginSkills } from "./cases.ts";
import { COMMON_USAGE, finish, makeTempDir, parseRunOptions, removeTempDir, runCli, withoutShapeDiverVariables } from "./cli-common.ts";
import { estimateCostUsd, stopReason } from "./codex-events.ts";
import { type CaseOutcome, type OutcomeFields, outcomeFor, score, today } from "./score.ts";

const CLIENT = "antigravity";
const PLUGIN_NAME = "shapediver";
const RUN_TIMEOUT_MS = 300_000;

export function agy(args: readonly string[], options: SpawnSyncOptions = {}): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("agy", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], ...options, env: withoutShapeDiverVariables(options.env ?? process.env) });
  if (result.error !== undefined && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    throw new Error("agy is not installed (https://antigravity.google/docs/cli/install, or brew install --cask antigravity-cli)");
  }
  return { status: result.status, stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? "") };
}

/** Runs that fail in a row before the run stops: a quota or login problem worded in a way stopReason misses. */
export const MAX_ERRORS_IN_A_ROW = 3;

/**
 * Why a failed agy run should stop the whole eval: no valid login, or no quota or credits left.
 * Later cases would fail the same way, so they are reported as not run instead of failed.
 */
export function antigravityStopReason(error: string): "auth_failed" | "provider_limit" | undefined {
  if (/authenticat|sign[ -]?in|log[ -]?in required|not logged in|\b401\b|unauthori[sz]ed/i.test(error)) return "auth_failed";
  if (/resource[_ ]exhausted|exhausted|quota|credits?|usage limit|rate limit|too many requests|\b429\b|\b402\b|limit reached|out of tokens/i.test(error)) return "provider_limit";
  return stopReason(error);
}

/** Names of the plugins agy lists as installed. */
export function installedPlugins(listJson: string): string[] {
  try {
    const list = JSON.parse(listJson) as unknown;
    if (!Array.isArray(list)) return [];
    return list.map((item) => (typeof item === "object" && item !== null ? String((item as { name?: unknown }).name ?? "") : "")).filter((name) => name !== "");
  } catch {
    return [];
  }
}

export async function main(argv: readonly string[]): Promise<number> {
  const options = parseRunOptions(argv);
  if (options.help) {
    console.log(
      `usage: npm run eval:antigravity -- [options]\n\n${COMMON_USAGE}\n` +
        "Uses your own agy login. Installs the plugin from this checkout for the run and uninstalls it afterwards;\n" +
        "refuses to start when a plugin named shapediver is already installed. Cost: estimated from token usage\n" +
        "at assumed list prices (see codex-events.ts); a Google AI plan is billed by plan, not per token.",
    );
    return 0;
  }
  if (options.baseline) console.error("antigravity: --baseline is not supported; running with the plugin only");
  if (options.concurrency !== undefined) throw new Error("--concurrency is for the Claude runner only");
  if (options.provider !== undefined) throw new Error("--provider is for the Codex runner only");
  const known = pluginSkills(join(REPO_ROOT, PLUGIN_DIR));
  const loadOptions: Parameters<typeof loadCases>[0] = { root: REPO_ROOT, source: options.source, warn: (message) => console.error(message) };
  if (options.casesFile !== undefined) loadOptions.routingFile = options.casesFile;
  const cases = filterCases(loadCases(loadOptions), options.casePattern, options.limit);
  if (cases.length === 0) {
    console.error("no cases selected");
    return 2;
  }
  if (installedPlugins(agy(["plugin", "list", "--json"]).stdout).includes(PLUGIN_NAME)) {
    console.error(`antigravity: a plugin named ${PLUGIN_NAME} is already installed in agy; uninstall it first (agy plugin uninstall ${PLUGIN_NAME}), so this run does not replace it`);
    return 2;
  }

  const temp = makeTempDir("shapediver-antigravity-evals");
  let installed = false;
  try {
    const install = agy(["plugin", "install", join(REPO_ROOT, PLUGIN_DIR)]);
    if (install.status !== 0) throw new Error(`agy plugin install failed: ${(install.stderr || install.stdout).trim()}`);
    installed = true;

    const eventsDir = join(temp, "events");
    mkdirSync(eventsDir);
    let costUsd = 0;
    let partialReason: string | undefined;
    let errorsInARow = 0;
    const outcomes: CaseOutcome[] = [];
    console.error(`antigravity: ${cases.length} case(s), ${options.runs} run(s) each, cost cap $${options.maxCostUsd} (estimated)`);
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
        // agy takes the prompt as the value of --print, attached to the flag.
        const args = ["--output-format", "stream-json", "--mode", "plan"];
        if (options.model !== undefined) args.push("--model", options.model);
        args.push(`--print=${routingCase.query}`);
        const result = agy(args, { cwd: work, timeout: RUN_TIMEOUT_MS });
        writeFileSync(join(eventsDir, `${routingCase.id}-${run}.jsonl`), result.stdout);
        const parsed = parseAntigravityEvents(result.stdout, known);
        costUsd += estimateCostUsd({ inputTokens: parsed.usage.inputTokens, cachedInputTokens: 0, outputTokens: parsed.usage.outputTokens });
        if (parsed.error === undefined && result.status !== 0) parsed.error = `agy exited with ${result.status ?? "a signal (timeout?)"}`;
        if (parsed.error !== undefined) {
          const detail = parsed.error === "no result event" && result.stderr.trim() !== "" ? `${parsed.error}: ${result.stderr.trim().split("\n").at(-1) ?? ""}` : parsed.error;
          errors.push(detail);
          errorsInARow += 1;
          partialReason = antigravityStopReason(detail) ?? (errorsInARow >= MAX_ERRORS_IN_A_ROW ? "errors_in_a_row" : undefined);
          if (partialReason !== undefined) console.error(`antigravity: stopping (${partialReason}): ${detail}`);
          continue;
        }
        errorsInARow = 0;
        fields.trials += 1;
        if (isCorrect(routingCase.expect, parsed.used, known)) fields.correct += 1;
        for (const skill of parsed.used) if (!fields.used?.includes(skill)) fields.used?.push(skill);
      }
      if (errors.length > 0) fields.error = [...new Set(errors)].join("; ");
      else if (fields.trials === 0) fields.error = "not run";
      outcomes.push(outcomeFor(routingCase, fields));
      console.error(`  ${routingCase.id}: ${fields.correct}/${fields.trials}${fields.used?.length ? ` (${fields.used.join(", ")})` : ""}`);
    }
    const scoreOptions: Parameters<typeof score>[1] = { client: CLIENT, date: today(), partial: partialReason !== undefined, costUsd, costEstimated: true };
    if (partialReason !== undefined) scoreOptions.partialReason = partialReason;
    return finish(REPO_ROOT, score(outcomes, scoreOptions), options.json);
  } finally {
    if (installed) {
      const removed = agy(["plugin", "uninstall", PLUGIN_NAME]);
      if (removed.status !== 0) console.error(`antigravity: could not uninstall ${PLUGIN_NAME}; run agy plugin uninstall ${PLUGIN_NAME}`);
    }
    removeTempDir(temp, options.keepTemp);
  }
}

if (import.meta.main) await runCli(main);
