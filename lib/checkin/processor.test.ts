import { describe, expect, it } from "vitest";
import { applyMonthlyCheckIn } from "@/lib/checkin/processor";
import { createInitialOnboardingState } from "@/lib/onboarding/schema";

describe("Monthly Check-In processor", () => {
  it("updates profile with confirmation, reruns plan, updates health score, and returns summary + 1 next step", () => {
    const draft = {
      ...createInitialOnboardingState(),
      consentAccepted: true as const,
    };

    const result = applyMonthlyCheckIn({
      input: {
        confirmed: true,
        monthKey: "2026-11",
        incomeChanged: true,
        newMonthlyIncomeInr: 120_000,
        expensesChanged: false,
        goalChanged: false,
        hitSavingTarget: true,
        actualMonthlySavingInr: 73_000,
        mood: "CONFIDENT",
        onboardingDraft: draft,
      },
      streakCount: 2,
    });

    expect(result.updatedDraft.income.monthlyTakeHomeInr).toBe(120_000);
    expect(result.summary.afterSurplusInr).toBeGreaterThan(
      result.summary.beforeSurplusInr
    );
    expect(result.summary.afterHealthScore).toBeGreaterThanOrEqual(
      result.summary.beforeHealthScore
    );
    expect(result.summary.changesApplied[0]).toContain("1,20,000");
    expect(result.summary.suggestedNextStep.length).toBeGreaterThan(5);
  });
});
