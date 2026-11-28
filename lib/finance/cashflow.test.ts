import { describe, expect, it } from "vitest";
import { calculateCashFlowMetrics } from "@/lib/finance";

describe("calculateCashFlowMetrics", () => {
  it("computes surplus, savings rate, DTI, and 6-month emergency target", () => {
    const result = calculateCashFlowMetrics({
      monthlyIncomeInr: 120_000,
      monthlyExpensesInr: 50_000,
      monthlyEmiInr: 20_000,
      liquidAssetsInr: 150_000,
    });

    expect(result.monthlySurplusInr).toBe(50_000);
    expect(result.savingsRatePct).toBe(41.67);
    expect(result.debtToIncomePct).toBe(16.67);
    expect(result.emergencyFundTargetInr).toBe(300_000);
    expect(result.emergencyFundGapInr).toBe(150_000);
    expect(result.emergencyMonthsCovered).toBe(3);
    expect(result.flags).toEqual(["EMERGENCY_FUND_GAP"]);
  });

  it("returns status flags on zero income, negative surplus, and high DTI without throwing", () => {
    const zeroIncome = calculateCashFlowMetrics({
      monthlyIncomeInr: 0,
      monthlyExpensesInr: 30_000,
      monthlyEmiInr: 10_000,
      liquidAssetsInr: 0,
    });

    expect(zeroIncome.monthlySurplusInr).toBe(-40_000);
    expect(zeroIncome.savingsRatePct).toBe(0);
    expect(zeroIncome.flags).toContain("NEGATIVE_OR_ZERO_INCOME");
    expect(zeroIncome.flags).toContain("NEGATIVE_SURPLUS");
    expect(zeroIncome.flags).toContain("HIGH_DEBT_LOAD");
    expect(zeroIncome.flags).toContain("EMERGENCY_FUND_GAP");

    const highDti = calculateCashFlowMetrics({
      monthlyIncomeInr: 100_000,
      monthlyExpensesInr: 40_000,
      monthlyEmiInr: 45_000,
      liquidAssetsInr: 300_000,
    });
    expect(highDti.debtToIncomePct).toBe(45);
    expect(highDti.flags).toContain("HIGH_DEBT_LOAD");
    expect(highDti.emergencyFundGapInr).toBe(0);
  });

  it("clamps NaN and negative inputs safely without throwing", () => {
    const result = calculateCashFlowMetrics({
      monthlyIncomeInr: Number.NaN,
      monthlyExpensesInr: -5_000,
      monthlyEmiInr: Number.POSITIVE_INFINITY,
      liquidAssetsInr: -100,
    });

    expect(result.monthlyIncomeInr).toBe(0);
    expect(result.monthlyExpensesInr).toBe(0);
    expect(result.flags).toContain("INVALID_INPUT_CLAMPED");
    expect(result.flags).toContain("NEGATIVE_OR_ZERO_INCOME");
  });
});
