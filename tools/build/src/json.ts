// Small JSON helpers shared by the generator and the checks.

import { readFileSync } from "node:fs";

export type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue };

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readJsonObject(file: string): JsonObject {
  const value: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!isJsonObject(value)) {
    throw new Error(`${file}: expected a JSON object`);
  }
  return value;
}

/** Two-space JSON with a trailing newline; key order is the insertion order. */
export function toJsonText(value: JsonValue): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * Deep-merges `override` over `base` without mutating either.
 * Objects merge key by key; arrays and scalars in `override` replace.
 * Keys of `base` keep their position; new keys are appended.
 */
export function deepMerge(base: JsonObject, override: JsonObject): JsonObject {
  const result: JsonObject = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = result[key];
    result[key] = isJsonObject(current) && isJsonObject(value) ? deepMerge(current, value) : structuredClone(value);
  }
  return result;
}

/** Returns a copy whose top-level keys follow `order`; unknown keys follow in their current order. */
export function orderKeys(value: JsonObject, order: readonly string[]): JsonObject {
  const result: JsonObject = {};
  for (const key of order) {
    const entry = value[key];
    if (entry !== undefined) result[key] = entry;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (!(key in result)) result[key] = entry;
  }
  return result;
}

/** Reads a nested property, or undefined when any step is missing or not an object. */
export function getPath(value: JsonValue | undefined, path: readonly string[]): JsonValue | undefined {
  let current: JsonValue | undefined = value;
  for (const key of path) {
    if (!isJsonObject(current)) return undefined;
    current = current[key];
  }
  return current;
}
