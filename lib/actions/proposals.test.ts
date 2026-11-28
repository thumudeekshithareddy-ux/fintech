import { describe, expect, it } from "vitest";
import { createInitialOnboardingState } from "@/lib/onboarding/schema";
import { buildActionProposal } from "./proposals";

describe("Action Card proposal engine", () => {
  it("computes deterministic before/after impact, risks, and OTP gate for sensitive goal changes", () => {
    const draft = createInitialOnboardingState();
    draft.consentAccepted = true;
    const targetGoal = draft.goals.goals[0];
    expect(targetGoal).toBeDefined();

    // Small change (<20% target and <2y timeline): no OTP required
    const minor = buildActionProposal({
      draft,
      payload: {
        actionType: "EDIT_GOAL",
        goalId: targetGoal!.id,
        newYearsToGoal: targetGoal!.yearsToGoal + 0.5,
      },
    });
    expect(minor.requiresOtp).toBe(false);
    expect(minor.risks.length).toBeGreaterThan(0);
    expect(minor.impact.details.length).toBeGreaterThan(0);

    // Major change (>=2 years): OTP required
    const major = buildActionProposal({
      draft,
      payload: {
        actionType: "EDIT_GOAL",
        goalId: targetGoal!.id,
        newYearsToGoal: targetGoal!.yearsToGoal + 3,
      },
    });
    expect(major.requiresOtp).toBe(true);
    expect(major.otpReason).toBeTruthy();
  });

  it("gates saving target shifts >= ₹5,000 and scenario adoption with OTP", () => {
    const draft = createInitialOnboardingState();
    draft.consentAccepted = true;

    const savingProposal = buildActionProposal({
      draft,
      currentMonthlySavingTargetInr: 20_000,
      payload: {
        actionType: "CHANGE_SAVING_TARGET",
        newMonthlySavingTargetInr: 30_000,
        currentMonthlySavingTargetInr: 20_000,
      },
    });
    expect(savingProposal.requiresOtp).toBe(true);

    const scenarioProposal = buildActionProposal({
      draft,
      payload: {
        actionType: "ADOPT_SCENARIO",
        scenarioName: "3-month career break + ₹5,000 raise",
        events: [
          {
            id: "ev-1",
            type: "RAISE",
            title: "Raise",
            incomeDeltaPct: 10,
          },
        ],
        sliders: {},
      },
    });
    expect(scenarioProposal.requiresOtp).toBe(true);
    expect(
      scenarioProposal.afterPlan.cashFlow.monthlyIncomeInr
    ).toBeGreaterThan(scenarioProposal.beforePlan.cashFlow.monthlyIncomeInr);
  });
});
