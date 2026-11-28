import { describe, expect, it } from "vitest";
import {
  calculateAnnuityCorpusRequired,
  calculateRetirementCorpus,
} from "@/lib/finance";

describe("retirement corpus calculator", () => {
  it("calculates low/base/high corpus and SIPs for standard working age profile", () => {
    const ret = calculateRetirementCorpus({
      currentAge: 30,
      retirementAge: 60,
      lifeExpectancyAge: 85,
      monthlyExpensesTodayInr: 50_000,
      expenseReplacementRatioPct: 80,
      existingRetirementCorpusInr: 500_000,
      annualStepUpPct: 8,
    });

    expect(ret.yearsToRetirement).toBe(30);
    expect(ret.retirementDurationYears).toBe(25);
    expect(ret.monthlyExpenseAtRetirementInr).toBeGreaterThan(200_000);

    // Conservative (low return) scenario requires larger corpus and higher SIP than optimistic (high)
    expect(ret.requiredCorpusInr.low).toBeGreaterThan(
      ret.requiredCorpusInr.base
    );
    expect(ret.requiredCorpusInr.base).toBeGreaterThan(
      ret.requiredCorpusInr.high
    );
    expect(ret.requiredMonthlySipInr.low).toBeGreaterThan(
      ret.requiredMonthlySipInr.base
    );
    expect(ret.requiredStepUpInitialSipInr.base).toBeLessThan(
      ret.requiredMonthlySipInr.base
    );
    expect(ret.flags).toEqual([]);
  });

  it("handles zero real return (post-retirement return === inflation) without NaN", () => {
    const corpus = calculateAnnuityCorpusRequired(100_000, 6, 6, 20);
    expect(corpus).toBeCloseTo(100_000 * 240, 2);
  });

  it("emits flag when user is already at or past retirement age without throwing", () => {
    const ret = calculateRetirementCorpus({
      currentAge: 62,
      retirementAge: 60,
      lifeExpectancyAge: 85,
      monthlyExpensesTodayInr: 40_000,
    });

    expect(ret.yearsToRetirement).toBe(0);
    expect(ret.flags).toContain("ALREADY_RETIRED_OR_AT_RETIREMENT");
    expect(ret.requiredCorpusInr.base).toBeGreaterThan(0);
  });
});
