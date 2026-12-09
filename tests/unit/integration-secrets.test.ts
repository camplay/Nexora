import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, hashState, newOAuthState, newPkce, SecretsUnavailable } from "@/server/integrations/secrets";

const key = randomBytes(32).toString("base64");

describe("integration secrets", () => {
  it("round-trips and never stores the plain text", () => {
    const stored = encryptSecret("EAAB-token-123", "conn:1", key);
    expect(stored).toMatch(/^v1\./);
    expect(stored).not.toContain("EAAB");
    expect(decryptSecret(stored, "conn:1", key)).toBe("EAAB-token-123");
  });

  it("uses a new nonce every time", () => {
    expect(encryptSecret("same", "c", key)).not.toBe(encryptSecret("same", "c", key));
  });

  it("refuses a ciphertext moved to another row, a tampered one, or the wrong key", () => {
    const stored = encryptSecret("token", "conn:1", key);
    expect(() => decryptSecret(stored, "conn:2", key)).toThrow();
    const parts = stored.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join("."), "conn:1", key)).toThrow();
    expect(() => decryptSecret(stored, "conn:1", randomBytes(32).toString("base64"))).toThrow();
  });

  it("says plainly when no key is set", () => {
    expect(() => encryptSecret("x", "c", undefined)).toThrow(SecretsUnavailable);
    expect(() => encryptSecret("x", "c", "short")).toThrow(SecretsUnavailable);
  });

  it("makes OAuth state and PKCE values", () => {
    const s = newOAuthState();
    expect(s.hash).toBe(hashState(s.state));
    expect(s.hash).toMatch(/^[0-9a-f]{64}$/);
    const p = newPkce();
    expect(p.verifier.length).toBeGreaterThanOrEqual(43);
    expect(p.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
