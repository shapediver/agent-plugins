// Schema check: validates manifests against the vendored JSON schemas.
// Never downloads; `npm run schemas:refresh` does that.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { SCHEMAS_DIR } from "../paths.ts";
import { SCHEMAS, metaFileName } from "../schemas.ts";
import type { SchemaMeta, VendoredSchema } from "../schemas.ts";
import { result } from "./types.ts";
import type { CheckContext, CheckResult } from "./types.ts";

const addFormats = addFormatsModule.default;

export interface SchemaCheckOptions {
  /** Folder with the vendored schemas; defaults to tools/build/schemas under the root. */
  readonly schemasDir?: string;
  readonly schemas?: readonly VendoredSchema[];
}

export async function checkSchemas(context: CheckContext, options: SchemaCheckOptions = {}): Promise<CheckResult> {
  const out = result("schemas");
  const schemasDir = options.schemasDir ?? join(context.root, SCHEMAS_DIR);
  for (const schema of options.schemas ?? SCHEMAS) {
    const loaded = loadSchema(schemasDir, schema, out.errors);
    if (loaded === undefined) continue;
    const ajv = newAjv(loaded);
    addFormats(ajv);
    let validate;
    try {
      validate = ajv.compile(loaded);
    } catch (error) {
      out.errors.push(`${schema.file}: schema does not compile: ${String(error)}`);
      continue;
    }
    for (const target of schema.targets) {
      const file = join(context.root, target);
      if (!existsSync(file)) {
        out.errors.push(`${target}: missing (validated against ${schema.url})`);
        continue;
      }
      let data: unknown;
      try {
        data = JSON.parse(readFileSync(file, "utf8"));
      } catch (error) {
        out.errors.push(`${target}: not valid JSON: ${String(error)}`);
        continue;
      }
      if (!validate(data)) {
        for (const error of validate.errors ?? []) {
          const where = error.instancePath === "" ? "(root)" : error.instancePath;
          const extra = "additionalProperty" in error.params ? ` "${String(error.params.additionalProperty)}"` : "";
          out.errors.push(`${target} ${where}: ${error.message ?? "invalid"}${extra} (${schema.url})`);
        }
      }
    }
  }
  return out;
}

const DRAFT_07 = /^https?:\/\/json-schema\.org\/draft-07\/schema#?$/;

/** Draft 2020-12 by default; draft-07 schemas (such as the MCP Bundle manifest) get the draft-07 validator. */
function newAjv(schema: object): Ajv | Ajv2020 {
  const declared = (schema as { $schema?: unknown }).$schema;
  const options = { allErrors: true, strict: true } as const;
  return typeof declared === "string" && DRAFT_07.test(declared) ? new Ajv(options) : new Ajv2020(options);
}

function loadSchema(schemasDir: string, schema: VendoredSchema, errors: string[]): object | undefined {
  const metaFile = join(schemasDir, metaFileName(schema));
  const schemaFile = join(schemasDir, schema.file);
  if (!existsSync(metaFile)) {
    errors.push(`${schema.file}: not vendored (no ${metaFileName(schema)}); run npm run schemas:refresh`);
    return undefined;
  }
  const meta = JSON.parse(readFileSync(metaFile, "utf8")) as SchemaMeta;
  if (meta.status !== "ok") {
    errors.push(
      `${schema.url} did not resolve at the last refresh (${meta.checked ?? "unknown date"}: ${meta.error ?? "no detail"}); ` +
        `files it covers are not validated: ${schema.targets.join(", ")}`,
    );
    return undefined;
  }
  if (!existsSync(schemaFile)) {
    errors.push(`${schema.file}: missing although ${metaFileName(schema)} says it was fetched; run npm run schemas:refresh`);
    return undefined;
  }
  const body = readFileSync(schemaFile);
  const sha256 = createHash("sha256").update(body).digest("hex");
  if (sha256 !== meta.sha256) {
    errors.push(`${schema.file}: sha256 ${sha256} does not match ${metaFileName(schema)} (${meta.sha256 ?? "none"}); do not edit vendored schemas`);
    return undefined;
  }
  return JSON.parse(body.toString("utf8")) as object;
}
