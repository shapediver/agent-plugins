// Discovery of Grasshopper documents served by the ShapeDiver Grasshopper
// plugin's local compute on 127.0.0.1.
//
// TODO(grasshopper-plugin): confirm discovery file format (SS-10371). The plugin
// has not released its discovery files yet. Until it does, this reads JSON files
// from the directory in SHAPEDIVER_LOCAL_DISCOVERY_DIR (unset: local compute is
// not available) in the assumed format below; only `parseDiscoveryFile` and
// `DirectoryDiscovery` change when the real format lands.
//
//   { "port": 8123, "ticket": "<ticket>", "document_path": "C:/…/model.gh",
//     "document_name": "model.gh", "document_id": "<id>" }
//
// The ticket is a credential: it is only ever sent to that document's own
// 127.0.0.1 port and never appears in a tool result.

import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { LOCAL_PORT_RANGE } from "../egress.ts";

export const ENV_LOCAL_DISCOVERY_DIR = "SHAPEDIVER_LOCAL_DISCOVERY_DIR";

/** Largest discovery file read; real ones are a few hundred bytes. */
const MAX_FILE_BYTES = 64 * 1024;

export interface LocalDocument {
  /** Stable key: the document id, else the discovery file name. */
  readonly id: string;
  readonly name: string;
  readonly port: number;
  readonly documentPath: string | null;
  /** Credential for this document's local compute; never returned to the model. */
  readonly ticket: string;
}

export interface LocalDiscovery {
  /** Null when local compute is available, else why not. */
  readonly unavailableReason: string | null;
  list(): Promise<LocalDocument[]>;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Parses one discovery file; null when it is not a valid local compute entry. */
export function parseDiscoveryFile(content: unknown, fileName: string): LocalDocument | null {
  if (content === null || typeof content !== "object") return null;
  const c = content as Record<string, unknown>;
  const port = typeof c["port"] === "number" ? c["port"] : Number(c["port"]);
  if (!Number.isInteger(port) || port < LOCAL_PORT_RANGE.min || port > LOCAL_PORT_RANGE.max) return null;
  const ticket = str(c["ticket"]);
  if (ticket === null) return null;
  // Only 127.0.0.1 is ever contacted; a file naming another host is rejected.
  const host = str(c["host"]);
  if (host !== null && host !== "127.0.0.1") return null;
  const documentPath = str(c["document_path"]);
  const name = str(c["document_name"]) ?? (documentPath ? basename(documentPath.replace(/\\/g, "/")) : null) ?? fileName.replace(/\.json$/i, "");
  const id = str(c["document_id"]) ?? fileName.replace(/\.json$/i, "");
  return { id, name, port, documentPath, ticket };
}

/** The view of a document that tool results may show (no ticket). */
export function publicView(doc: LocalDocument): Record<string, unknown> {
  return { id: doc.id, name: doc.name, port: doc.port, document_path: doc.documentPath };
}

export class DirectoryDiscovery implements LocalDiscovery {
  readonly #dir: string | null;

  constructor(dir: string | null | undefined) {
    this.#dir = dir && dir.trim() !== "" && !/\$\{[^}]*\}/.test(dir) ? dir.trim() : null;
  }

  get unavailableReason(): string | null {
    return this.#dir === null
      ? "Local compute is not available: no discovery directory is configured (SHAPEDIVER_LOCAL_DISCOVERY_DIR). The Grasshopper plugin release with local compute is pending."
      : null;
  }

  async list(): Promise<LocalDocument[]> {
    if (this.#dir === null) return [];
    let names: string[];
    try {
      names = await readdir(this.#dir);
    } catch {
      return [];
    }
    const docs: LocalDocument[] = [];
    for (const name of names.filter((n) => n.toLowerCase().endsWith(".json")).sort()) {
      const file = join(this.#dir, name);
      try {
        const info = await stat(file);
        if (!info.isFile() || info.size > MAX_FILE_BYTES) continue;
        const doc = parseDiscoveryFile(JSON.parse(await readFile(file, "utf8")), name);
        if (doc) docs.push(doc);
      } catch {
        // Skip unreadable or half-written files.
      }
    }
    return docs;
  }
}
