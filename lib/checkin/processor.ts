import { z } from "zod";
import {
  evaluateProactiveNudges,
  generatePlan,
  type GeneratedPlan,
  type ProactiveNudge,
} from "@/lib/finance";
import {
  mapOnboardingToPlannerInput,
  onboardingDataSchema,
  type OnboardingDraftState,
} from "@/lib/onboarding/schema";

export const monthlyCheckInBodySchema = z.object({
  confirmed: z.literal(true),
  monthKey: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  incomeChanged: z.boolean(),
  newMonthlyIncomeInr: z.number().min(0).max(100_000_000).optional(),
  expensesChanged: z.boolean(),
  newMonthlyExpensesInr: z.number().min(0).max(50_000_000).optional(),
  goalChanged: z.boolean(),
  goalId: z.string().optional(),
  newGoalTargetInr: z.number().min(1_000).max(500_000_000).optional(),
  newGoalYears: z.number().min(0.5).max(50).optional(),
  hitSavingTarget: z.boolean(),
  actualMonthlySavingInr: z.number().min(0).max(100_000_000),
  mood: z.enum(["CALM", "CONFIDENT", "STRESSED", "UNSURE"]).default("CALM"),
  notes: z.string().trim().max(400).optional(),
  onboardingDraft: onboardingDataSchema,
});

export type MonthlyCheckInInput = z.infer<typeof monthlyCheckInBodySchema>;

export interface MonthlyCheckInSummary {
  monthKey: string;
  beforeSurplusInr: number;
  afterSurplusInr: number;
  beforeHealthScore: number;
  afterHealthScore: number;
  healthScoreDelta: number;
  hitSavingTarget: boolean;
  actualMonthlySavingInr: number;
  requiredBaseSipInr: number;
  changesApplied: string[];
  suggestedNextStep: string;
  nudges: ProactiveNudge[];
}

export function applyMonthlyCheckIn(params: {
  input: MonthlyCheckInInput;
  streakCount?: number;
}): {
  updatedDraft: OnboardingDraftState;
  beforePlan: GeneratedPlan;
  afterPlan: GeneratedPlan;
  summary: MonthlyCheckInSummary;
} {
  const { input, streakCount = 1 } = params;
  const monthKey = input.monthKey ?? new Date().toISOString().slice(0, 7);
  const beforePlan = generatePlan(
    mapOnboardingToPlannerInput(input.onboardingDraft)
  );

  const updatedDraft: OnboardingDraftState = {
    ...input.onboardingDraft,
    income: { ...input.onboardingDraft.income },
    expenses: { ...input.onboardingDraft.expenses },
    goals: {
      ...input.onboardingDraft.goals,
      goals: input.onboardingDraft.goals.goals.map((g) => ({ ...g })),
    },
  };

  const changesApplied: string[] = [];

  if (
    input.incomeChanged &&
    input.newMonthlyIncomeInr !== undefined &&
    input.newMonthlyIncomeInr !== beforePlan.cashFlow.monthlyIncomeInr
  ) {
    updatedDraft.income.monthlyTakeHomeInr = input.newMonthlyIncomeInr;
    updatedDraft.income.otherMonthlyIncomeInr = 0;
    changesApplied.push(
      `Monthly income updated to ₹${input.newMonthlyIncomeInr.toLocaleString("en-IN")}`
    );
  }

  if (
    input.expensesChanged &&
    input.newMonthlyExpensesInr !== undefined &&
    input.newMonthlyExpensesInr !== beforePlan.cashFlow.monthlyExpensesInr
  ) {
    updatedDraft.expenses.essentialMonthlyExpensesInr =
      input.newMonthlyExpensesInr;
    updatedDraft.expenses.lifestyleMonthlyExpensesInr = 0;
    changesApplied.push(
      `Monthly expenses updated to ₹${input.newMonthlyExpensesInr.toLocaleString("en-IN")}`
    );
  }

  if (input.goalChanged && updatedDraft.goals.goals.length > 0) {
    const targetId = input.goalId ?? updatedDraft.goals.goals[0]!.id;
    updatedDraft.goals.goals = updatedDraft.goals.goals.map((g) => {
      if (g.id !== targetId) return g;
      return {
        ...g,
        targetTodayInr: input.newGoalTargetInr ?? g.targetTodayInr,
        yearsToGoal: input.newGoalYears ?? g.yearsToGoal,
      };
    });
    changesApplied.push("Updated goal target/timeline");
  }

  if (changesApplied.length === 0) {
    changesApplied.push(
      "No income, expense, or goal changes—plan stayed steady"
    );
  }

  const afterPlan = generatePlan(mapOnboardingToPlannerInput(updatedDraft));
  const topAction = afterPlan.healthScore.topActions[0];
  const nudges = evaluateProactiveNudges({
    plan: afterPlan,
    currentMonthKey: monthKey,
    lastCheckInMonthKey: monthKey,
    actualMonthlySavingInr: input.actualMonthlySavingInr,
    checkInStreakCount: streakCount,
  });

  const suggestedNextStep = topAction
    ? `${topAction.title} (+${topAction.pointsGain} Health Score pts)`
    : "Keep your monthly check-in streak going next month!";

  return {
    updatedDraft,
    beforePlan,
    afterPlan,
    summary: {
      monthKey,
      beforeSurplusInr: beforePlan.cashFlow.monthlySurplusInr,
      afterSurplusInr: afterPlan.cashFlow.monthlySurplusInr,
      beforeHealthScore: beforePlan.healthScore.totalScore,
      afterHealthScore: afterPlan.healthScore.totalScore,
      healthScoreDelta:
        afterPlan.healthScore.totalScore - beforePlan.healthScore.totalScore,
      hitSavingTarget: input.hitSavingTarget,
      actualMonthlySavingInr: input.actualMonthlySavingInr,
      requiredBaseSipInr: afterPlan.totalRequiredBaseSipInr,
      changesApplied,
      suggestedNextStep,
      nudges,
    },
  };
}
