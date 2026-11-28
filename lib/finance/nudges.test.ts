import { describe, expect, it } from "vitest";
import { evaluateProactiveNudges, generatePlan } from "@/lib/finance";

describe("deterministic proactive nudges", () => {
  it("triggers check-in, emergency gap, debt, insurance, and streak nudges deterministically", () => {
    const plan = generatePlan({
      monthlyIncomeInr: 120_000,
      monthlyExpensesInr: 50_000,
      liquidAssetsInr: 100_000, // Gap: 2,00,000
      debts: [
        {
          id: "cc",
          label: "Card",
          outstandingInr: 50_000,
          emiInr: 5_000,
          annualInterestPct: 36,
          remainingMonths: 12,
        },
      ],
      insurance: { adultsCount: 1, dependentsCount: 1 },
      goals: [
        {
          id: "g1",
          title: "Home",
          targetTodayInr: 1_500_000,
          yearsToGoal: 6,
          priority: 1,
        },
      ],
    });

    const nudges = evaluateProactiveNudges({
      plan,
      currentMonthKey: "2026-11",
      lastCheckInMonthKey: "2026-10",
      actualMonthlySavingInr: 10_000,
      checkInStreakCount: 3,
    });

    const types = nudges.map((n) => n.type);
    expect(types).toContain("CHECKIN_DUE");
    expect(types).toContain("EMERGENCY_GAP");
    expect(types).toContain("HIGH_INTEREST_DEBT");
    expect(types).toContain("INSURANCE_GAP");
    expect(types).toContain("SAVING_SHORTFALL");
    expect(types).toContain("HABIT_STREAK");
  });
});
