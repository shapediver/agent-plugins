// Fixed repository paths (main plan, "Repository and package layout").

import { fileURLToPath } from "node:url";

/** Absolute path of the repository root. */
export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** Plugin package directory, repository-relative. */
export const PLUGIN_DIR = "plugins/shapediver";
/** Source manifest, repository-relative. */
export const SOURCE_MANIFEST = `${PLUGIN_DIR}/plugin.json`;
/** Per-client override files, repository-relative. */
export const OVERRIDES_DIR = "tools/build/overrides";
/** Vendored JSON schemas, repository-relative. */
export const SCHEMAS_DIR = "tools/build/schemas";
