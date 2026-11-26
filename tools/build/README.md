# tools/build

Generator and validators (M0). Contract:

- Inputs: `plugins/shapediver/plugin.json`, `plugins/shapediver/mcp.json`, `overrides/<client>.json`.
- Outputs: every file marked "generated" in the main plan's repository layout, including the root marketplace files.
- Copies the root `plugin.json` version into every output.
- CI fails when committed outputs differ from a fresh run, then runs each client's validator.
