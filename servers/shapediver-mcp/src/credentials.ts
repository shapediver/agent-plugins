// Credentials come only from the environment (method A: the client's secure
// prompt; method B: CI). The server never stores them.

import { DEFAULT_PLATFORM_URL } from "./config.ts";

export const ENV_KEY_ID = "SHAPEDIVER_ACCESS_KEY_ID";
export const ENV_KEY_SECRET = "SHAPEDIVER_ACCESS_KEY_SECRET";
export const ENV_PLATFORM_URL = "SHAPEDIVER_PLATFORM_URL";

export type Env = Readonly<Record<string, string | undefined>>;

export interface Credentials {
  readonly keyId: string;
  readonly keySecret: string;
}

export interface CredentialState {
  /** Present only when both key id and secret are set. */
  readonly credentials: Credentials | null;
  /** Platform base URL without trailing slash. */
  readonly platformUrl: string;
}

/**
 * A value counts as absent when it is empty, only whitespace, or still an
 * unexpanded placeholder such as `${SHAPEDIVER_ACCESS_KEY_ID}` or
 * `${user_config.key}` (clients that do not substitute leave those behind).
 */
export function isAbsent(value: string | undefined): boolean {
  if (value === undefined) return true;
  const trimmed = value.trim();
  if (trimmed === "") return true;
  return /^\$\{[^}]*\}$/.test(trimmed) || /\$\{[^}]*\}/.test(trimmed);
}

export function readCredentials(env: Env): CredentialState {
  const keyId = env[ENV_KEY_ID];
  const keySecret = env[ENV_KEY_SECRET];
  const url = env[ENV_PLATFORM_URL];
  const platformUrl = (isAbsent(url) ? DEFAULT_PLATFORM_URL : (url as string).trim()).replace(/\/+$/, "");
  const credentials =
    isAbsent(keyId) || isAbsent(keySecret)
      ? null
      : { keyId: (keyId as string).trim(), keySecret: (keySecret as string).trim() };
  return { credentials, platformUrl };
}
