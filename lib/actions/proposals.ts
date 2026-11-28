import { z } from "zod";
import {
  generatePlan,
  simulateExploration,
  type GeneratedPlan,
  type LifeEventSpec,
  type TradeoffSlidersInput,
} from "@/lib/finance";
import { formatINRCompact, type SupportedLocale } from "@/lib/format/inr";
import {
  mapOnboardingToPlannerInput,
  type OnboardingDraftState,
} from "@/lib/onboarding/schema";
import { sanitizePlainText } from "@/lib/security/sanitize";

export const actionProposalInputSchema = z.discriminatedUnion("actionType", [
  z.object({
    actionType: z.literal("EDIT_GOAL"),
    goalId: z.string().min(1),
    newTargetTodayInr: z.number().min(1_000).max(500_000_000).optional(),
    newYearsToGoal: z.number().min(0.5).max(50).optional(),
    reason: z.string().max(300).optional(),
  }),
  z.object({
    actionType: z.literal("CHANGE_SAVING_TARGET"),
    newMonthlySavingTargetInr: z.number().min(0).max(100_000_000),
    currentMonthlySavingTargetInr: z
      .number()
      .min(0)
      .max(100_000_000)
      .optional(),
    reason: z.string().max(300).optional(),
  }),
  z.object({
    actionType: z.literal("ADOPT_SCENARIO"),
    scenarioId: z.string().max(100).optional(),
    scenarioName: z.string().min(1).max(120),
    events: z.array(z.custom<LifeEventSpec>()).max(12).default([]),
    sliders: z.custom<TradeoffSlidersInput>().default({}),
    reason: z.string().max(300).optional(),
  }),
]);

export type ActionProposalRequest = z.infer<typeof actionProposalInputSchema>;

export interface BuiltActionProposal {
  actionType: ActionProposalRequest["actionType"];
  title: string;
  whatSummary: string;
  whySummary: string;
  requiresOtp: boolean;
  otpReason: string | null;
  impact: {
    healthScoreBefore: number;
    healthScoreAfter: number;
    monthlySurplusBeforeInr: number;
    monthlySurplusAfterInr: number;
    requiredBaseSipBeforeInr: number;
    requiredBaseSipAfterInr: number;
    emergencyGapBeforeInr: number;
    emergencyGapAfterInr: number;
    details: string[];
  };
  risks: string[];
  payload: ActionProposalRequest;
  updatedDraft: OnboardingDraftState;
  beforePlan: GeneratedPlan;
  afterPlan: GeneratedPlan;
  newMonthlySavingTargetInr?: number;
}

/**
 * Applies a validated action proposal onto an OnboardingDraftState without mutating the input.
 */
export function applyActionProposalToDraft(
  draft: OnboardingDraftState,
  payload: ActionProposalRequest
): {
  updatedDraft: OnboardingDraftState;
  newMonthlySavingTargetInr?: number;
} {
  if (payload.actionType === "EDIT_GOAL") {
    const updatedDraft: OnboardingDraftState = {
      ...draft,
      goals: {
        ...draft.goals,
        goals: draft.goals.goals.map((g) =>
          g.id === payload.goalId
            ? {
                ...g,
                targetTodayInr: payload.newTargetTodayInr ?? g.targetTodayInr,
                yearsToGoal: payload.newYearsToGoal ?? g.yearsToGoal,
              }
            : g
        ),
      },
    };
    return { updatedDraft };
  }

  if (payload.actionType === "CHANGE_SAVING_TARGET") {
    return {
      updatedDraft: draft,
      newMonthlySavingTargetInr: Math.round(payload.newMonthlySavingTargetInr),
    };
  }

  // ADOPT_SCENARIO: apply life-event & slider adjustments deterministically to active draft
  const basePlan = generatePlan(mapOnboardingToPlannerInput(draft));
  const sim = simulateExploration({
    basePlan,
    events: payload.events,
    sliders: payload.sliders,
  });

  const targetIncome = sim.afterPlan.cashFlow.monthlyIncomeInr;
  const nonEmiExpenses = Math.max(0, sim.afterPlan.cashFlow.monthlyExpensesInr);
  const currentEssential = draft.expenses.essentialMonthlyExpensesInr;
  const currentLifestyle = draft.expenses.lifestyleMonthlyExpensesInr;
  const currentTotal = Math.max(1, currentEssential + currentLifestyle);
  const essentialShare = currentEssential / currentTotal;

  const updatedDraft: OnboardingDraftState = {
    ...draft,
    income: {
      ...draft.income,
      monthlyTakeHomeInr: Math.max(
        0,
        targetIncome - draft.income.otherMonthlyIncomeInr
      ),
    },
    expenses: {
      essentialMonthlyExpensesInr: Math.round(nonEmiExpenses * essentialShare),
      lifestyleMonthlyExpensesInr: Math.max(
        0,
        Math.round(nonEmiExpenses * (1 - essentialShare))
      ),
    },
    goals: {
      ...draft.goals,
      retirementAge: payload.sliders.retirementAge ?? draft.goals.retirementAge,
      goals: draft.goals.goals.map((g) => {
        const matched = sim.afterPlan.goals.find((sg) => sg.id === g.id);
        return matched
          ? {
              ...g,
              yearsToGoal: matched.yearsToGoal,
            }
          : g;
      }),
    },
  };

  return {
    updatedDraft,
    newMonthlySavingTargetInr: payload.sliders.monthlySavingInr ?? undefined,
  };
}

/**
 * Deterministically builds an Action Card (What, Why, Impact, Risks, OTP sensitivity).
 */
export function buildActionProposal(params: {
  draft: OnboardingDraftState;
  payload: ActionProposalRequest;
  locale?: SupportedLocale;
  currentMonthlySavingTargetInr?: number;
}): BuiltActionProposal {
  const { draft, payload, locale = "en" } = params;
  const beforePlan = generatePlan(mapOnboardingToPlannerInput(draft));
  const { updatedDraft, newMonthlySavingTargetInr } =
    applyActionProposalToDraft(draft, payload);
  const afterPlan = generatePlan(mapOnboardingToPlannerInput(updatedDraft));

  const risks: string[] = [
    "Projections assume configurable return bands (Low / Base / High) and are estimates, not guaranteed returns.",
  ];

  let title = "Review Plan Action";
  let whatSummary = "";
  let whySummary = sanitizePlainText(payload.reason ?? "", 240);
  let requiresOtp = false;
  let otpReason: string | null = null;
  const details: string[] = [];

  if (payload.actionType === "EDIT_GOAL") {
    const beforeGoal = draft.goals.goals.find((g) => g.id === payload.goalId);
    const afterGoal = updatedDraft.goals.goals.find(
      (g) => g.id === payload.goalId
    );
    const goalTitle = beforeGoal?.title ?? payload.goalId;
    title = `Update Goal: ${goalTitle}`;
    whatSummary = `Change "${goalTitle}" from ${formatINRCompact(beforeGoal?.targetTodayInr ?? 0, { locale })} in ${beforeGoal?.yearsToGoal ?? 0} yrs to ${formatINRCompact(afterGoal?.targetTodayInr ?? 0, { locale })} in ${afterGoal?.yearsToGoal ?? 0} yrs.`;
    if (!whySummary) {
      whySummary =
        "Aligns your goal amount and target horizon with your current capacity so monthly SIP stays realistic.";
    }

    const beforeGoalPlan = beforePlan.goals.find(
      (g) => g.id === payload.goalId
    );
    const afterGoalPlan = afterPlan.goals.find((g) => g.id === payload.goalId);
    if (beforeGoalPlan && afterGoalPlan) {
      details.push(
        `Goal Base SIP: ${formatINRCompact(beforeGoalPlan.requiredMonthlySipInr.base, { locale })}/mo -> ${formatINRCompact(afterGoalPlan.requiredMonthlySipInr.base, { locale })}/mo`
      );
      details.push(
        `Goal SIP Range (Low-High): ${formatINRCompact(afterGoalPlan.requiredMonthlySipInr.low, { locale })} - ${formatINRCompact(afterGoalPlan.requiredMonthlySipInr.high, { locale })}/mo`
      );
    }

    const targetRatioChange =
      beforeGoal && beforeGoal.targetTodayInr > 0
        ? Math.abs(
            (afterGoal?.targetTodayInr ?? 0) - beforeGoal.targetTodayInr
          ) / beforeGoal.targetTodayInr
        : 1;
    const yearsShift = beforeGoal
      ? Math.abs((afterGoal?.yearsToGoal ?? 0) - beforeGoal.yearsToGoal)
      : 0;

    if (targetRatioChange >= 0.2 || yearsShift >= 2) {
      requiresOtp = true;
      otpReason =
        "Goal change alters target by >=20% or timeline by >=2 years (sensitive plan change).";
    }

    if (
      afterPlan.cashFlow.monthlySurplusInr < afterPlan.totalRequiredBaseSipInr
    ) {
      risks.push(
        "Required Base SIP exceeds your current monthly surplus; other goals may slow down unless expenses shrink or timelines adjust."
      );
    }
  } else if (payload.actionType === "CHANGE_SAVING_TARGET") {
    const beforeTarget =
      params.currentMonthlySavingTargetInr ??
      payload.currentMonthlySavingTargetInr ??
      beforePlan.totalRequiredBaseSipInr;
    const nextTarget = Math.round(payload.newMonthlySavingTargetInr);
    title = "Update Monthly Saving Target";
    whatSummary = `Set monthly saving commitment from ${formatINRCompact(beforeTarget, { locale })}/mo to ${formatINRCompact(nextTarget, { locale })}/mo.`;
    if (!whySummary) {
      whySummary =
        nextTarget >= beforePlan.totalRequiredBaseSipInr
          ? "Brings monthly saving up to cover your base goal SIP requirement."
          : "Resets your monthly saving target to match what your budget can sustain calmly right now.";
    }
    details.push(
      `Plan Required Base SIP: ${formatINRCompact(beforePlan.totalRequiredBaseSipInr, { locale })}/mo`
    );
    details.push(
      `New Saving Target vs Surplus: ${formatINRCompact(nextTarget, { locale })} / ${formatINRCompact(beforePlan.cashFlow.monthlySurplusInr, { locale })}`
    );

    const delta = Math.abs(nextTarget - beforeTarget);
    const pctDelta = beforeTarget > 0 ? delta / beforeTarget : 1;
    if (delta >= 5_000 || pctDelta >= 0.15) {
      requiresOtp = true;
      otpReason =
        "Monthly saving target shift >= ₹5,000 or >= 15% requires OTP confirmation.";
    }
    if (nextTarget < beforePlan.totalRequiredBaseSipInr) {
      risks.push(
        "Saving below your Base SIP requirement will delay goal completion unless topped up in future months."
      );
    }
    if (nextTarget > beforePlan.cashFlow.monthlySurplusInr) {
      risks.push(
        "Target exceeds estimated monthly surplus; check that essentials and emergency cash are protected first."
      );
    }
  } else {
    const cleanName =
      sanitizePlainText(payload.scenarioName, 120) || "Scenario";
    title = `Adopt Scenario: ${cleanName}`;
    whatSummary = `Replace active cash flow & goal timeline parameters with simulated scenario "${cleanName}".`;
    if (!whySummary) {
      whySummary =
        "Commits your explored life-event or trade-off scenario as the new baseline plan and records a versioned snapshot.";
    }
    requiresOtp = true;
    otpReason =
      "Adopting a scenario rewrites active plan baselines and creates a new PlanVersion snapshot.";
    details.push(
      `Surplus: ${formatINRCompact(beforePlan.cashFlow.monthlySurplusInr, { locale })} -> ${formatINRCompact(afterPlan.cashFlow.monthlySurplusInr, { locale })}`
    );
    details.push(
      `Health Score: ${beforePlan.healthScore.totalScore}/100 -> ${afterPlan.healthScore.totalScore}/100`
    );
    if (payload.sliders.homeBudgetInr) {
      risks.push(
        "Home purchase budget assumptions affect liquidity; keep 6 months of essential expenses separate."
      );
    }
  }

  return {
    actionType: payload.actionType,
    title,
    whatSummary,
    whySummary,
    requiresOtp,
    otpReason,
    impact: {
      healthScoreBefore: beforePlan.healthScore.totalScore,
      healthScoreAfter: afterPlan.healthScore.totalScore,
      monthlySurplusBeforeInr: beforePlan.cashFlow.monthlySurplusInr,
      monthlySurplusAfterInr: afterPlan.cashFlow.monthlySurplusInr,
      requiredBaseSipBeforeInr: beforePlan.totalRequiredBaseSipInr,
      requiredBaseSipAfterInr: afterPlan.totalRequiredBaseSipInr,
      emergencyGapBeforeInr: beforePlan.cashFlow.emergencyFundGapInr,
      emergencyGapAfterInr: afterPlan.cashFlow.emergencyFundGapInr,
      details,
    },
    risks,
    payload,
    updatedDraft,
    beforePlan,
    afterPlan,
    newMonthlySavingTargetInr,
  };
}
