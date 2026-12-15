import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/env";

/** Compares two secrets in constant time (hashing first so lengths can't leak either). */
export function sameSecret(given: string, expected: string) {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/** True when the request carries "Bearer <CRON_SECRET>". Nothing passes until CRON_SECRET is set. */
export function cronAuthorized(authorization: string | null) {
  const secret = serverEnv().CRON_SECRET;
  if (!secret || !authorization?.startsWith("Bearer ")) return false;
  return sameSecret(authorization.slice(7), secret);
}
