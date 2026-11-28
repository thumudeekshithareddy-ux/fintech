import { describe, expect, it } from "vitest";
import { hashSecretToken } from "@/lib/db/crypto";
import { generateOtpCode, verifyOtpHash } from "@/lib/auth/otp";
import {
  packSessionCookie,
  unpackAndVerifySessionCookie,
} from "@/lib/auth/session";

describe("email OTP & session helpers", () => {
  it("generates 6-digit numeric OTP codes", () => {
    for (let i = 0; i < 20; i++) {
      const code = generateOtpCode();
      expect(code).toMatch(/^\d{6}$/);
    }
  });

  it("verifies OTP hashes in constant time and rejects invalid formats", () => {
    const pepper = "unit-test-pepper-1234";
    const code = "482910";
    const hash = hashSecretToken(code, pepper);

    expect(verifyOtpHash(code, hash, pepper)).toBe(true);
    expect(verifyOtpHash("482911", hash, pepper)).toBe(false);
    expect(verifyOtpHash("abc", hash, pepper)).toBe(false);
  });

  it("packs and verifies signed session cookies and rejects tampering", () => {
    const packed = packSessionCookie("sample-raw-session-token");
    expect(unpackAndVerifySessionCookie(packed)).toBe(
      "sample-raw-session-token"
    );
    expect(unpackAndVerifySessionCookie(`${packed}x`)).toBeNull();
    expect(unpackAndVerifySessionCookie("malformed")).toBeNull();
  });
});
