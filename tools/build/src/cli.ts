// Entry point for the build tooling: `node tools/build/src/cli.ts <command>`.

type Command = () => Promise<number>;

const commands: Record<string, Command> = {};

export async function main(argv: readonly string[]): Promise<number> {
  const name = argv[0];
  const command = name === undefined ? undefined : commands[name];
  if (command === undefined) {
    const known = Object.keys(commands).join(", ") || "(none yet)";
    console.error(`usage: cli.ts <command>\nknown commands: ${known}`);
    return 2;
  }
  return command();
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
