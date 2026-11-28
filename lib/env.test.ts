import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

describe("env validation", () => {
  it("provides safe defaults in development and test", () => {
    const env = parseEnv({ NODE_ENV: "test" });
    expect(env.NODE_ENV).toBe("test");
    expect(env.LLM_PROVIDER).toBe("mock");
    expect(env.ENCRYPTION_KEY).toHaveLength(64);
  });

  it("rejects missing production secrets", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "production",
      })
    ).toThrow();
  });

  it("requires GEMINI_API_KEY when LLM_PROVIDER is gemini", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "development",
        LLM_PROVIDER: "gemini",
      })
    ).toThrow(/GEMINI_API_KEY/);
  });

  it("accepts valid production configuration", () => {
    const env = parseEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/futurebuddy",
      SESSION_SECRET: "a".repeat(32),
      ENCRYPTION_KEY: "f".repeat(64),
      OTP_PEPPER: "b".repeat(16),
      LLM_PROVIDER: "gemini",
      GEMINI_API_KEY: "test-key",
    });
    expect(env.LLM_PROVIDER).toBe("gemini");
    expect(env.LLM_MODEL).toBe("gemini-2.5-flash");
  });
});
