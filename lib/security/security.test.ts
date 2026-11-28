import { describe, expect, it } from "vitest";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  resetRateLimitStoreForTests,
} from "./rate-limit";
import { sanitizeErrorMessage, sanitizePlainText } from "./sanitize";

describe("Security hardening helpers", () => {
  it("strips control chars and HTML tags from plain text inputs", () => {
    expect(sanitizePlainText("  <script>alert(1)</script> Home\nGoal  ")).toBe(
      "alert(1) Home Goal"
    );
    expect(
      sanitizeErrorMessage(new Error("Email user@example.com failed"))
    ).toContain("[REDACTED_EMAIL]");
  });

  it("enforces sliding window rate limits with Retry-After headers", () => {
    resetRateLimitStoreForTests();
    const cfg = { windowMs: 60_000, maxRequests: 2 };
    const r1 = checkRateLimit("test:1", cfg, 1000);
    const r2 = checkRateLimit("test:1", cfg, 2000);
    const r3 = checkRateLimit("test:1", cfg, 3000);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThan(0);
    expect(buildRateLimitHeaders(r3)).toHaveProperty("Retry-After");
  });
});
