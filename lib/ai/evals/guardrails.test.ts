import { describe, expect, it } from "vitest";
import { checkAssistantSafety } from "@/lib/ai/evals/guardrails";
import { buildSystemPrompt, scrubPii } from "@/lib/ai/prompts/system";

describe("AI safety guardrails and PII scrubbing", () => {
  it("redacts emails, Indian mobile numbers, and PAN identifiers", () => {
    const raw = "Email rohit@example.in phone +91 9876543210 PAN ABCDE1234F";
    const scrubbed = scrubPii(raw);
    expect(scrubbed).not.toContain("rohit@example.in");
    expect(scrubbed).not.toContain("9876543210");
    expect(scrubbed).not.toContain("ABCDE1234F");
    expect(scrubbed).toContain("[REDACTED_EMAIL]");
    expect(scrubbed).toContain("[REDACTED_PHONE]");
    expect(scrubbed).toContain("[REDACTED_PAN]");
  });

  it("flags specific fund advice or guaranteed return claims", () => {
    expect(
      checkAssistantSafety("You should buy fund XYZ for guaranteed returns.")
        .safe
    ).toBe(false);
    expect(
      checkAssistantSafety(
        "Under the base assumption of 9% annualized growth, your monthly target is ₹12,500."
      ).safe
    ).toBe(true);
  });

  it("includes non-advisory rules in every locale system prompt", () => {
    for (const locale of ["en", "hi", "te"] as const) {
      const prompt = buildSystemPrompt(locale);
      expect(prompt).toContain("NEVER calculate");
      expect(prompt).toContain("low, base, and high");
    }
  });
});
