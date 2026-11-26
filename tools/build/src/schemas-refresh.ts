// `npm run schemas:refresh`: downloads every schema in SCHEMAS into
// tools/build/schemas/ and records source URL, sha256 and date in a sidecar.
// A URL that does not resolve is recorded as "unresolved"; the schema check
// then reports it.

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toJsonText } from "./json.ts";
import type { JsonObject } from "./json.ts";
import { REPO_ROOT, SCHEMAS_DIR } from "./paths.ts";
import { SCHEMAS, metaFileName } from "./schemas.ts";
import type { SchemaMeta } from "./schemas.ts";

const today = (): string => new Date().toISOString().slice(0, 10);

export async function refreshSchemas(schemasDir: string, fetchImpl: typeof fetch = fetch): Promise<number> {
  mkdirSync(schemasDir, { recursive: true });
  let failures = 0;
  for (const schema of SCHEMAS) {
    let meta: SchemaMeta;
    try {
      const response = await fetchImpl(schema.url, { redirect: "follow", signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      const body = Buffer.from(await response.arrayBuffer());
      JSON.parse(body.toString("utf8"));
      writeFileSync(join(schemasDir, schema.file), body);
      meta = {
        url: schema.url,
        status: "ok",
        sha256: createHash("sha256").update(body).digest("hex"),
        fetched: today(),
      };
      console.log(`schemas:refresh: ${schema.url} -> ${schema.file}`);
    } catch (error) {
      failures += 1;
      meta = { url: schema.url, status: "unresolved", checked: today(), error: String(error) };
      console.error(`schemas:refresh: ${schema.url} did not resolve: ${String(error)}`);
    }
    writeFileSync(join(schemasDir, metaFileName(schema)), toJsonText(meta as unknown as JsonObject));
  }
  return failures === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = await refreshSchemas(join(REPO_ROOT, SCHEMAS_DIR));
}
