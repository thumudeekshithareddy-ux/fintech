import { describe, expect, it } from "vitest";
import { evaluateHabitsAndMilestones, generatePlan } from "@/lib/finance";

describe("habit streaks and emergency milestones", () => {
  it("tracks 25/50/75/100% emergency milestones, check-in streaks, and on-time saving", () => {
    const plan50 = generatePlan({
      monthlyIncomeInr: 120_000,
      monthlyExpensesInr: 50_000, // Emergency target = 3,00,000
      liquidAssetsInr: 150_000, // 50%
      goals: [
        {
          id: "g1",
          title: "Home",
          targetTodayInr: 1_000_000,
          yearsToGoal: 5,
          priority: 1,
        },
      ],
    });

    const summary = evaluateHabitsAndMilestones({
      plan: plan50,
      checkInStreakCount: 4,
      onTimeSavingStreakCount: 3,
      actualMonthlySavingInr: 60_000,
    });

    expect(summary.emergencyProgressPct).toBe(50);
    expect(summary.highestEmergencyMilestonePct).toBe(50);
    expect(summary.celebrationKey).toBe("EMERGENCY_50");
    expect(summary.isOnTimeSavingThisMonth).toBe(true);
    expect(summary.emergencyMilestones.map((m) => m.achieved)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("reaches 100% milestone and caps cleanly when liquid assets exceed 6 months", () => {
    const planFull = generatePlan({
      monthlyIncomeInr: 100_000,
      monthlyExpensesInr: 40_000,
      liquidAssetsInr: 300_000, // > 2,40,000
    });

    const summary = evaluateHabitsAndMilestones({
      plan: planFull,
      checkInStreakCount: 1,
    });
    expect(summary.emergencyProgressPct).toBe(100);
    expect(summary.highestEmergencyMilestonePct).toBe(100);
    expect(summary.celebrationKey).toBe("EMERGENCY_100");
  });
});
