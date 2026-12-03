// `node tools/build/src/mcpb.ts`: builds the Claude Desktop extension (Claude
// delta, sections 3 and 4). Assembles dist/mcpb/ from the generated manifest
// packaging/mcpb/manifest.json, the bundled server plugins/shapediver/server/index.mjs
// and the PNG icon, then packs it with the `mcpb` CLI into
// dist/shapediver-<version>.mcpb.
//
// Nothing is downloaded at run time: when the CLI is missing, the script prints
// the command that installs it and exits 1. The script never signs: M1 releases
// ship the .mcpb with SHA-256 sums and a build attestation, no certificate
// signature (M1 plan, D11).

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { MCPB_ICON, SERVER_ENTRY, generate, loadInputs } from "./generate.ts";
import { readJsonObject } from "./json.ts";
import { MCPB_MANIFEST, PLUGIN_DIR, REPO_ROOT } from "./paths.ts";

/** The `mcpb` CLI release this script is tested with (npm package @anthropic-ai/mcpb). */
export const MCPB_CLI_VERSION = "2.1.2";
/**
 * The CLI lives in its own locked workspace, `packaging/mcpb-cli/` (package.json, lockfile,
 * .npmrc with scripts off), apart from the repository's lockfile; its advisories are assessed
 * there (review X08). The release workflow and developers install it the same way.
 */
export const MCPB_CLI_DIR = "packaging/mcpb-cli";
export const MCPB_INSTALL_COMMAND = `npm ci --prefix ${MCPB_CLI_DIR} --ignore-scripts`;

/** The locked CLI if installed, else `mcpb` from PATH. */
export function mcpbBinary(root: string): string {
  const local = join(root, MCPB_CLI_DIR, "node_modules", ".bin", process.platform === "win32" ? "mcpb.cmd" : "mcpb");
  return existsSync(local) ? local : "mcpb";
}
/** Bundle staging folder and output folder, repository-relative (both git-ignored via dist/). */
export const BUNDLE_DIR = "dist/mcpb";
export const OUTPUT_DIR = "dist";

export interface BundleFile {
  /** Repository-relative source. */
  readonly from: string;
  /** Path inside the bundle. */
  readonly to: string;
}

/** Every file that goes into the bundle. */
export function bundleFiles(): BundleFile[] {
  return [
    { from: MCPB_MANIFEST, to: "manifest.json" },
    { from: `${PLUGIN_DIR}/${SERVER_ENTRY}`, to: SERVER_ENTRY },
    { from: `${PLUGIN_DIR}/${SERVER_NOTICES}`, to: SERVER_NOTICES },
    // ShapeDiver's own MIT licence text; the manifest's "license" field is only its name (review X15).
    { from: `${PLUGIN_DIR}/LICENSE`, to: "LICENSE" },
    { from: `${PLUGIN_DIR}/assets/${MCPB_ICON}`, to: MCPB_ICON },
  ];
}

/** Licences of the packages bundled in the server, written by the server build (M1 plan, WP9). */
export const SERVER_NOTICES = "server/THIRD_PARTY_NOTICES.txt";

/** Reasons the bundle cannot be assembled from `root`; an empty list means it can. */
export function bundleProblems(root: string): string[] {
  const problems: string[] = [];
  const manifest = join(root, MCPB_MANIFEST);
  if (!existsSync(manifest)) {
    problems.push(`${MCPB_MANIFEST} is missing; run npm run build`);
  } else if (readFileSync(manifest, "utf8") !== generate(loadInputs(root)).get(MCPB_MANIFEST)) {
    problems.push(`${MCPB_MANIFEST} differs from a fresh generator run; run npm run build`);
  }
  const server = `${PLUGIN_DIR}/${SERVER_ENTRY}`;
  if (!existsSync(join(root, server))) {
    problems.push(`${server} is missing; build the server (servers/shapediver-mcp) into the plugin first`);
  }
  const notices = `${PLUGIN_DIR}/${SERVER_NOTICES}`;
  if (!existsSync(join(root, notices))) {
    problems.push(`${notices} is missing; npm run build:server writes it with the bundle`);
  }
  if (!existsSync(join(root, PLUGIN_DIR, "LICENSE"))) problems.push(`${PLUGIN_DIR}/LICENSE is missing; the bundle carries the licence text`);
  const icon = `${PLUGIN_DIR}/assets/${MCPB_ICON}`;
  if (!existsSync(join(root, icon))) {
    problems.push(`${icon} is missing; MCP Bundles need a PNG icon`);
  }
  return problems;
}

/** Copies the bundle files into a fresh `outDir`. Returns the bundle-relative paths written. */
export function assembleBundle(root: string, outDir: string): string[] {
  rmSync(outDir, { recursive: true, force: true });
  const written: string[] = [];
  for (const file of bundleFiles()) {
    const target = join(outDir, file.to);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(root, file.from), target);
    written.push(file.to);
  }
  return written;
}

export function bundleFileName(root: string): string {
  const version = readJsonObject(join(root, MCPB_MANIFEST)).version;
  if (typeof version !== "string" || version === "") throw new Error(`${MCPB_MANIFEST}: "version" missing`);
  return `shapediver-${version}.mcpb`;
}

function installed(bin: string): boolean {
  return spawnSync(bin, ["--version"], { encoding: "utf8" }).error === undefined;
}

export function packMcpb(root: string): number {
  const problems = bundleProblems(root);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`mcpb: ${problem}`);
    return 1;
  }
  const staging = join(root, BUNDLE_DIR);
  const files = assembleBundle(root, staging);
  console.log(`mcpb: assembled ${BUNDLE_DIR}: ${files.join(", ")}`);
  const bin = mcpbBinary(root);
  if (!installed(bin)) {
    console.error(`mcpb: the mcpb CLI is not installed, so ${BUNDLE_DIR} was not packed. Install it once with:\n  ${MCPB_INSTALL_COMMAND}`);
    return 1;
  }
  const output = join(root, OUTPUT_DIR, bundleFileName(root));
  const pack = spawnSync(bin, ["pack", staging, output], { cwd: root, stdio: "inherit" });
  if (pack.status !== 0) {
    console.error("mcpb: mcpb pack failed");
    return 1;
  }
  console.log(`mcpb: wrote ${OUTPUT_DIR}/${bundleFileName(root)} (not signed)`);
  console.log("mcpb: no certificate signature in M1; releases add SHA256SUMS and a build attestation (M1 plan, D11)");
  return 0;
}

if (import.meta.main) {
  process.exitCode = packMcpb(REPO_ROOT);
}
