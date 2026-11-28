import { describe, expect, it } from "vitest";
import { generatePlan } from "@/lib/finance";
import {
  consentStepSchema,
  createInitialOnboardingState,
  mapOnboardingToPlannerInput,
  onboardingDataSchema,
} from "@/lib/onboarding/schema";

describe("onboarding Zod validation and finance mapper", () => {
  it("requires explicit consent before storing data", () => {
    expect(
      consentStepSchema.safeParse({ consentAccepted: false }).success
    ).toBe(false);
    expect(consentStepSchema.safeParse({ consentAccepted: true }).success).toBe(
      true
    );
  });

  it("validates complete onboarding state and produces deterministic generatePlan output", () => {
    const draft = createInitialOnboardingState();
    draft.consentAccepted = true;
    draft.currentStep = 7;

    const parsed = onboardingDataSchema.safeParse(draft);
    expect(parsed.success).toBe(true);

    const plannerInput = mapOnboardingToPlannerInput(draft);
    const plan = generatePlan(plannerInput);

    expect(plan.cashFlow.monthlyIncomeInr).toBe(85_000);
    expect(plan.cashFlow.monthlyExpensesInr).toBe(47_000);
    expect(plan.goals).toHaveLength(1);
    expect(plan.retirement).not.toBeNull();
    expect(plan.assumptions.generalInflationPct).toBe(6);
  });
});
