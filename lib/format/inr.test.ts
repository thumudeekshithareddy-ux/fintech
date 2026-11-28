import { describe, expect, it } from "vitest";
import { formatINR, formatINRCompact } from "@/lib/format/inr";

describe("Indian INR formatting", () => {
  it("formats standard Indian comma grouping", () => {
    expect(formatINR(1234567)).toBe("₹12,34,567");
    expect(formatINR(100000)).toBe("₹1,00,000");
    expect(formatINR(10000000)).toBe("₹1,00,00,000");
  });

  it("handles negative numbers and zero safely", () => {
    expect(formatINR(0)).toBe("₹0");
    expect(formatINR(-50000)).toBe("-₹50,000");
    expect(formatINR(Number.NaN)).toBe("₹0");
  });

  it("formats compact lakhs and crores in English", () => {
    expect(formatINRCompact(150000)).toBe("₹1.5 L");
    expect(formatINRCompact(12500000)).toBe("₹1.25 Cr");
    expect(formatINRCompact(25000)).toBe("₹25K");
    expect(formatINRCompact(750)).toBe("₹750");
  });

  it("formats compact lakhs and crores in Hindi and Telugu", () => {
    expect(formatINRCompact(500000, { locale: "hi" })).toBe("₹5 लाख");
    expect(formatINRCompact(20000000, { locale: "te" })).toBe("₹2 కోట్లు");
  });

  it("supports planned locales (Tamil, Kannada, Marathi, Bengali)", () => {
    expect(formatINRCompact(500000, { locale: "ta" })).toBe("₹5 லட்சம்");
    expect(formatINRCompact(500000, { locale: "kn" })).toBe("₹5 ಲಕ್ಷ");
    expect(formatINRCompact(500000, { locale: "mr" })).toBe("₹5 लाख");
    expect(formatINRCompact(500000, { locale: "bn" })).toBe("₹5 লক্ষ");
  });
});
