// Entry point for the build tooling: `node tools/build/src/cli.ts <command>`.
//   build          regenerate every generated file
//   check          run every validator, including the drift check
//   release-check  fail while placeholder assets remain or the licence is missing

import { CHECKS, report } from "./checks/index.ts";
import { checkRelease } from "./checks/release.ts";
import { build } from "./generate.ts";
import { REPO_ROOT } from "./paths.ts";

type Command = () => Promise<number>;

const commands: Record<string, Command> = {
  async build() {
    const written = build(REPO_ROOT);
    console.log(written.length === 0 ? "build: all generated files up to date" : `build: wrote ${written.join(", ")}`);
    return 0;
  },
  async check() {
    const results = [];
    for (const check of CHECKS) results.push(await check({ root: REPO_ROOT }));
    return report(results);
  },
  async "release-check"() {
    return report([await checkRelease({ root: REPO_ROOT })]);
  },
};

export async function main(argv: readonly string[]): Promise<number> {
  const name = argv[0];
  const command = name === undefined ? undefined : commands[name];
  if (command === undefined) {
    console.error(`usage: cli.ts <command>\nknown commands: ${Object.keys(commands).join(", ")}`);
    return 2;
  }
  return command();
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
