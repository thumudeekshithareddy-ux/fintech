import { describe, expect, it } from "vitest";
import {
  calculateGoalPlan,
  futureValueSip,
  futureValueStepUpSip,
  solveRequiredMonthlySip,
  solveRequiredStepUpSip,
} from "@/lib/finance";

describe("goal & SIP deterministic math", () => {
  it("computes inflation-adjusted target and low/base/high SIP + step-up SIP", () => {
    const goal = calculateGoalPlan({
      id: "goal-home-dp",
      title: "Home Down Payment",
      targetTodayInr: 1_500_000,
      yearsToGoal: 10,
      annualStepUpPct: 10,
    });

    expect(goal.inflationPctUsed).toBe(6);
    expect(goal.returnBandUsedPct).toEqual({ low: 9, base: 12, high: 14 });
    // 15,00,000 * (1.06)^10 = 26,86,271.54 -> 26,86,272
    expect(goal.inflationAdjustedTargetInr).toBe(2_686_272);

    // Lower return requires higher SIP; higher return requires lower SIP
    expect(goal.requiredMonthlySipInr.low).toBeGreaterThan(
      goal.requiredMonthlySipInr.base
    );
    expect(goal.requiredMonthlySipInr.base).toBeGreaterThan(
      goal.requiredMonthlySipInr.high
    );

    // Initial step-up SIP is lower than flat SIP
    expect(goal.requiredStepUpInitialSipInr.base).toBeLessThan(
      goal.requiredMonthlySipInr.base
    );

    // Verify compounding matches funding gap closely
    const fvFlat = futureValueSip(
      goal.requiredMonthlySipInr.base,
      goal.returnBandUsedPct.base,
      goal.monthsToGoal
    );
    expect(Math.abs(fvFlat - goal.fundingGapInr.base)).toBeLessThanOrEqual(500);

    const fvStep = futureValueStepUpSip(
      goal.requiredStepUpInitialSipInr.base,
      10,
      goal.returnBandUsedPct.base,
      goal.monthsToGoal
    );
    expect(Math.abs(fvStep - goal.fundingGapInr.base)).toBeLessThanOrEqual(500);
  });

  it("supports configurable inflation and handles 0% return cleanly", () => {
    const goal = calculateGoalPlan({
      id: "goal-edu",
      title: "Child Higher Education",
      targetTodayInr: 1_000_000,
      yearsToGoal: 5,
      inflationPct: 9,
      returnBand: { low: 0, base: 0, high: 0 },
    });

    expect(goal.inflationPctUsed).toBe(9);
    const exactFlatSip = solveRequiredMonthlySip(
      goal.fundingGapInr.base,
      0,
      60
    );
    expect(Math.round(exactFlatSip)).toBe(goal.requiredMonthlySipInr.base);

    const stepUpZeroReturn = solveRequiredStepUpSip(600_000, 10, 0, 60);
    expect(futureValueStepUpSip(stepUpZeroReturn, 10, 0, 60)).toBeCloseTo(
      600_000,
      2
    );
  });

  it("emits flags for zero horizon, already funded goals, and invalid negative inputs", () => {
    const immediate = calculateGoalPlan({
      id: "goal-now",
      title: "Immediate Need",
      targetTodayInr: 200_000,
      yearsToGoal: 0,
    });
    expect(immediate.flags).toContain("ZERO_OR_NEGATIVE_HORIZON");
    expect(immediate.requiredMonthlySipInr.base).toBe(200_000);

    const funded = calculateGoalPlan({
      id: "goal-funded",
      title: "Already Funded",
      targetTodayInr: 500_000,
      yearsToGoal: 5,
      existingAllocatedInr: 600_000,
    });
    expect(funded.fundingGapInr.base).toBe(0);
    expect(funded.requiredMonthlySipInr.base).toBe(0);
    expect(funded.flags).toContain("ALREADY_FUNDED");

    const invalid = calculateGoalPlan({
      id: "goal-bad",
      title: "Bad Inputs",
      targetTodayInr: -50_000,
      yearsToGoal: -2,
    });
    expect(invalid.targetTodayInr).toBe(0);
    expect(invalid.yearsToGoal).toBe(0);
    expect(invalid.flags).toContain("INVALID_INPUT_CLAMPED");
    expect(invalid.flags).toContain("ZERO_OR_NEGATIVE_HORIZON");
  });
});
