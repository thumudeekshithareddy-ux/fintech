import { describe, expect, it } from "vitest";
import { decryptField, encryptField, hashLookupValue } from "@/lib/db/crypto";

const TEST_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("field-level PII encryption", () => {
  it("encrypts and decrypts UTF-8 strings cleanly", () => {
    const secret = "ananya.sharma@example.in";
    const encrypted = encryptField(secret, TEST_KEY);
    expect(encrypted).not.toContain("ananya");
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(decryptField(encrypted, TEST_KEY)).toBe(secret);
  });

  it("uses unique random IVs per encryption", () => {
    const a = encryptField("same-value", TEST_KEY);
    const b = encryptField("same-value", TEST_KEY);
    expect(a).not.toBe(b);
  });

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptField("sensitive-note", TEST_KEY);
    const tampered = `${encrypted.slice(0, -2)}AA`;
    expect(() => decryptField(tampered, TEST_KEY)).toThrow();
  });

  it("normalizes email casing/whitespace for deterministic lookup hashes", () => {
    const h1 = hashLookupValue("  User@Example.IN ", "test-pepper-123456");
    const h2 = hashLookupValue("user@example.in", "test-pepper-123456");
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });
});
