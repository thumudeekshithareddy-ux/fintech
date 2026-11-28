import { z } from "zod";
import type { PlannerProfileInput } from "@/lib/finance";

export const employmentTypeSchema = z.enum([
  "SALARIED",
  "SELF_EMPLOYED",
  "FREELANCE",
  "OTHER",
]);

export const consentStepSchema = z.object({
  consentAccepted: z.literal(true, {
    error: "Please accept the privacy and Phase 1 planning terms to continue.",
  }),
});

export const incomeStepSchema = z.object({
  displayName: z.string().trim().max(80).optional().default(""),
  employmentType: employmentTypeSchema,
  monthlyTakeHomeInr: z.number().min(0).max(100_000_000),
  otherMonthlyIncomeInr: z.number().min(0).max(100_000_000).default(0),
  annualGrowthPct: z.number().min(0).max(30).default(6),
  currentAge: z.number().int().min(18).max(85),
  dependentsCount: z.number().int().min(0).max(15).default(0),
});

export const expensesStepSchema = z.object({
  essentialMonthlyExpensesInr: z.number().min(0).max(50_000_000),
  lifestyleMonthlyExpensesInr: z.number().min(0).max(50_000_000).default(0),
});

export const debtCategorySchema = z.enum([
  "HOME_LOAN",
  "EDUCATION_LOAN",
  "CAR_LOAN",
  "PERSONAL_LOAN",
  "CREDIT_CARD",
  "OTHER",
]);

export const debtEntrySchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(80),
  category: debtCategorySchema,
  outstandingInr: z.number().min(0).max(500_000_000),
  emiInr: z.number().min(0).max(50_000_000),
  annualInterestPct: z.number().min(0).max(60),
  remainingMonths: z.number().int().min(1).max(480),
});

export const debtsStepSchema = z.object({
  hasNoDebts: z.boolean().default(false),
  debts: z.array(debtEntrySchema).max(20),
});

export const savingsStepSchema = z.object({
  emergencyLiquidInr: z.number().min(0).max(500_000_000),
  retirementSavingsInr: z.number().min(0).max(500_000_000).default(0),
  equityInvestmentsInr: z.number().min(0).max(500_000_000).default(0),
  otherInvestmentsInr: z.number().min(0).max(500_000_000).default(0),
  existingTermLifeCoverInr: z.number().min(0).max(500_000_000).default(0),
  existingHealthCoverInr: z.number().min(0).max(100_000_000).default(0),
});

export const goalCategorySchema = z.enum([
  "HOME",
  "EDUCATION",
  "VEHICLE",
  "TRAVEL",
  "WEDDING",
  "OTHER",
]);

export const goalEntrySchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(80),
  category: goalCategorySchema,
  targetTodayInr: z.number().min(1_000).max(500_000_000),
  yearsToGoal: z.number().min(0.5).max(50),
  priority: z.number().int().min(1).max(10),
  existingAllocatedInr: z.number().min(0).max(500_000_000).default(0),
  annualStepUpPct: z.number().min(0).max(30).default(5),
});

export const goalsStepSchema = z.object({
  includeRetirement: z.boolean().default(true),
  retirementAge: z.number().int().min(40).max(80).default(60),
  goals: z.array(goalEntrySchema).min(1).max(15),
});

export const riskStepSchema = z.object({
  horizonYears: z.number().min(0.5).max(50),
  incomeStabilityScore: z.number().int().min(1).max(5),
  drawdownComfortScore: z.number().int().min(1).max(5),
  investingExperienceScore: z.number().int().min(1).max(5),
  emergencyReadinessScore: z.number().int().min(1).max(5),
  timelineFlexibilityScore: z.number().int().min(1).max(5),
});

export const onboardingDataSchema = z.object({
  consentAccepted: z.literal(true),
  currentStep: z.number().int().min(0).max(7).default(0),
  income: incomeStepSchema,
  expenses: expensesStepSchema,
  debts: debtsStepSchema,
  savings: savingsStepSchema,
  goals: goalsStepSchema,
  risk: riskStepSchema,
});

export type OnboardingDraftState = {
  consentAccepted: boolean;
  currentStep: number;
  income: z.infer<typeof incomeStepSchema>;
  expenses: z.infer<typeof expensesStepSchema>;
  debts: z.infer<typeof debtsStepSchema>;
  savings: z.infer<typeof savingsStepSchema>;
  goals: z.infer<typeof goalsStepSchema>;
  risk: z.infer<typeof riskStepSchema>;
};

export function createInitialOnboardingState(): OnboardingDraftState {
  return {
    consentAccepted: false,
    currentStep: 0,
    income: {
      displayName: "",
      employmentType: "SALARIED",
      monthlyTakeHomeInr: 85_000,
      otherMonthlyIncomeInr: 0,
      annualGrowthPct: 6,
      currentAge: 30,
      dependentsCount: 1,
    },
    expenses: {
      essentialMonthlyExpensesInr: 35_000,
      lifestyleMonthlyExpensesInr: 12_000,
    },
    debts: {
      hasNoDebts: true,
      debts: [],
    },
    savings: {
      emergencyLiquidInr: 150_000,
      retirementSavingsInr: 200_000,
      equityInvestmentsInr: 100_000,
      otherInvestmentsInr: 0,
      existingTermLifeCoverInr: 0,
      existingHealthCoverInr: 500_000,
    },
    goals: {
      includeRetirement: true,
      retirementAge: 60,
      goals: [
        {
          id: "goal-1",
          title: "Home Down Payment",
          category: "HOME",
          targetTodayInr: 1_500_000,
          yearsToGoal: 6,
          priority: 1,
          existingAllocatedInr: 100_000,
          annualStepUpPct: 5,
        },
      ],
    },
    risk: {
      horizonYears: 6,
      incomeStabilityScore: 3,
      drawdownComfortScore: 3,
      investingExperienceScore: 2,
      emergencyReadinessScore: 3,
      timelineFlexibilityScore: 3,
    },
  };
}

export function mapOnboardingToPlannerInput(
  state: OnboardingDraftState
): PlannerProfileInput {
  const totalMonthlyIncome =
    state.income.monthlyTakeHomeInr + state.income.otherMonthlyIncomeInr;
  const totalMonthlyExpenses =
    state.expenses.essentialMonthlyExpensesInr +
    state.expenses.lifestyleMonthlyExpensesInr;

  return {
    monthlyIncomeInr: totalMonthlyIncome,
    monthlyExpensesInr: totalMonthlyExpenses,
    liquidAssetsInr: state.savings.emergencyLiquidInr,
    debts: state.debts.hasNoDebts ? [] : state.debts.debts,
    insurance: {
      adultsCount: 1,
      dependentsCount: state.income.dependentsCount,
      existingTermLifeCoverInr: state.savings.existingTermLifeCoverInr,
      existingHealthCoverInr: state.savings.existingHealthCoverInr,
    },
    goals: state.goals.goals.map((g) => ({
      id: g.id,
      title: g.title,
      targetTodayInr: g.targetTodayInr,
      yearsToGoal: g.yearsToGoal,
      priority: g.priority,
      inflationCategory: g.category === "EDUCATION" ? "EDUCATION" : "GENERAL",
      existingAllocatedInr: g.existingAllocatedInr,
      annualStepUpPct: g.annualStepUpPct,
    })),
    retirement: state.goals.includeRetirement
      ? {
          currentAge: state.income.currentAge,
          retirementAge: state.goals.retirementAge,
          monthlyExpensesTodayInr: totalMonthlyExpenses,
          existingRetirementCorpusInr: state.savings.retirementSavingsInr,
        }
      : undefined,
    riskQuestionnaire: {
      horizonYears: state.risk.horizonYears,
      incomeStabilityScore: state.risk.incomeStabilityScore,
      drawdownComfortScore: state.risk.drawdownComfortScore,
      investingExperienceScore: state.risk.investingExperienceScore,
      emergencyReadinessScore: state.risk.emergencyReadinessScore,
      timelineFlexibilityScore: state.risk.timelineFlexibilityScore,
    },
  };
}
