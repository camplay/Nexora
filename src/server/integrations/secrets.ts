import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Encryption for third-party tokens (OAuth access and refresh tokens, PKCE verifiers).
 * AES-256-GCM with a key that lives only in the INTEGRATIONS_ENCRYPTION_KEY env var, so a copy
 * of the database alone reveals nothing usable. Stored as "v<version>.<iv>.<tag>.<data>"
 * (base64url parts); the version lets the key be rotated later.
 *
 * Tokens decrypted here must never be returned to the browser, logged, or put in errors.
 */

export const KEY_VERSION = 1;

export class SecretsUnavailable extends Error {
  constructor() {
    super("Connected accounts aren't set up on Nexora yet.");
  }
}

function keyFrom(base64: string | undefined): Buffer {
  if (!base64) throw new SecretsUnavailable();
  const key = Buffer.from(base64, "base64");
  if (key.length !== 32) throw new SecretsUnavailable();
  return key;
}

/** Associated data ties a ciphertext to the row it was written for, so it can't be swapped. */
export function encryptSecret(plain: string, context: string, keyBase64 = process.env.INTEGRATIONS_ENCRYPTION_KEY): string {
  const key = keyFrom(keyBase64);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v${KEY_VERSION}.${iv.toString("base64url")}.${tag.toString("base64url")}.${data.toString("base64url")}`;
}

export function decryptSecret(stored: string, context: string, keyBase64 = process.env.INTEGRATIONS_ENCRYPTION_KEY): string {
  const key = keyFrom(keyBase64);
  const parts = stored.split(".");
  if (parts.length !== 4 || parts[0] !== `v${KEY_VERSION}`) throw new Error("Unreadable secret.");
  const [, iv, tag, data] = parts.map((p, i) => (i === 0 ? Buffer.alloc(0) : Buffer.from(p, "base64url")));
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

/** A fresh OAuth state value and the hash stored in oauth_states (the raw value is never stored). */
export function newOAuthState() {
  const state = randomBytes(32).toString("base64url");
  return { state, hash: hashState(state) };
}

export function hashState(state: string) {
  return createHash("sha256").update(state).digest("hex");
}

/** PKCE (RFC 7636) verifier and its S256 challenge. */
export function newPkce() {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}
