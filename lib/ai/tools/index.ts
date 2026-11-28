import { z } from "zod";
import {
  PRESET_EVENT_DEFAULTS,
  buildRentVsBuyComparison,
  comparePlans,
  generatePlan,
  rescheduleGoalOnTimeline,
  runWhatIf,
  simulateExploration,
  type GeneratedPlan,
  type PlannerProfileInput,
  type PresetLifeEventType,
} from "@/lib/finance";
import type { LlmToolDefinition } from "@/lib/ai/types";

export const BUDDY_TOOL_DEFINITIONS: LlmToolDefinition[] = [
  {
    name: "get_profile_summary",
    description:
      "Returns non-PII summary of monthly income, expenses, EMIs, liquid savings, dependents, and goals.",
    parametersSchema: { type: "object", properties: {} },
  },
  {
    name: "get_plan",
    description:
      "Runs deterministic generatePlan() and returns cash flow, prioritized waterfall, and low/base/high goal SIPs.",
    parametersSchema: { type: "object", properties: {} },
  },
  {
    name: "run_what_if",
    description:
      "Runs deterministic runWhatIf() with income/expense deltas, extra EMI, or goal overrides and returns before/after diffs.",
    parametersSchema: {
      type: "object",
      properties: {
        monthlyIncomeDeltaInr: { type: "number" },
        monthlyExpenseDeltaInr: { type: "number" },
        extraDebtEmiInr: { type: "number" },
        stepUpPctOverride: { type: "number" },
        retirementAgeOverride: { type: "number" },
      },
    },
  },
  {
    name: "run_life_event",
    description:
      "Simulates a preset or custom life event (RAISE, JOB_LOSS, NEW_BABY, BUYING_HOME, MARRIAGE, MEDICAL_EMERGENCY, CAREER_BREAK, RELOCATING, CUSTOM).",
    parametersSchema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: [
            "RAISE",
            "JOB_LOSS",
            "NEW_BABY",
            "BUYING_HOME",
            "MARRIAGE",
            "MEDICAL_EMERGENCY",
            "CAREER_BREAK",
            "RELOCATING",
            "CUSTOM",
          ],
        },
        durationMonths: { type: "number" },
        oneTimeCostInr: { type: "number" },
        monthlyExpenseDeltaInr: { type: "number" },
        monthlyIncomeDeltaInr: { type: "number" },
        incomeDeltaPct: { type: "number" },
      },
      required: ["type"],
    },
  },
  {
    name: "get_health_score",
    description:
      "Returns the 0-100 Plan Health Score, 5 component breakdown, and top 3 actions with exact points gain.",
    parametersSchema: { type: "object", properties: {} },
  },
  {
    name: "compare_scenarios",
    description:
      "Compares Plan A vs Plan B (defaults to Rent & Invest vs Buy a Home) with cash flow, completion dates, and 5/10/20y net worth ranges.",
    parametersSchema: {
      type: "object",
      properties: {
        homeBudgetInr: { type: "number" },
        monthlyRentInr: { type: "number" },
      },
    },
  },
  {
    name: "explain_assumptions",
    description:
      "Returns exact inflation, return band, emergency fund, debt threshold, and FY tax reference assumptions used in the plan.",
    parametersSchema: { type: "object", properties: {} },
  },
  {
    name: "propose_goal_change",
    description:
      "Previews a proposed goal timeline or target amount change. ALWAYS requires explicit user confirmation before persisting.",
    parametersSchema: {
      type: "object",
      properties: {
        goalId: { type: "string" },
        newTargetTodayInr: { type: "number" },
        newYearsToGoal: { type: "number" },
        paused: { type: "boolean" },
      },
    },
  },
];

// Keep backwards-compatible alias
export const FUTUREBUDDY_TOOL_DEFINITIONS = BUDDY_TOOL_DEFINITIONS;

export interface BuddyToolContext {
  profile: PlannerProfileInput;
  basePlan?: GeneratedPlan;
}

export interface PendingGoalChangeProposal {
  requiresConfirmation: true;
  proposalId: string;
  goalId: string;
  goalTitle: string;
  newTargetTodayInr?: number;
  newYearsToGoal?: number;
  paused?: boolean;
  before: {
    targetTodayInr: number;
    yearsToGoal: number;
    requiredBaseSipInr: number;
  };
  after: {
    targetTodayInr: number;
    yearsToGoal: number;
    requiredBaseSipInr: number;
    requiredLowSipInr: number;
    requiredHighSipInr: number;
  };
}

const runWhatIfArgsSchema = z.object({
  monthlyIncomeDeltaInr: z.number().optional(),
  monthlyExpenseDeltaInr: z.number().optional(),
  extraDebtEmiInr: z.number().min(0).optional(),
  stepUpPctOverride: z.number().min(0).max(50).optional(),
  retirementAgeOverride: z.number().min(35).max(85).optional(),
});

const runLifeEventArgsSchema = z.object({
  type: z.enum([
    "RAISE",
    "JOB_LOSS",
    "NEW_BABY",
    "BUYING_HOME",
    "MARRIAGE",
    "MEDICAL_EMERGENCY",
    "CAREER_BREAK",
    "RELOCATING",
    "CUSTOM",
  ]),
  durationMonths: z.number().min(0).max(120).optional(),
  oneTimeCostInr: z.number().min(0).optional(),
  monthlyExpenseDeltaInr: z.number().optional(),
  monthlyIncomeDeltaInr: z.number().optional(),
  incomeDeltaPct: z.number().optional(),
});

const compareArgsSchema = z.object({
  homeBudgetInr: z.number().min(500_000).optional(),
  monthlyRentInr: z.number().min(0).optional(),
  scenarioLabelB: z.string().optional(),
});

const proposeGoalArgsSchema = z.object({
  goalId: z.string().optional(),
  newTargetTodayInr: z.number().min(1_000).optional(),
  newYearsToGoal: z.number().min(0.5).max(40).optional(),
  paused: z.boolean().optional(),
});

/**
 * Executes a single deterministic tool call strictly via /lib/finance.
 * Never returns PII and never mutates database state directly.
 */
export function executeBuddyTool(
  name: string,
  rawArgs: Record<string, unknown>,
  ctx: BuddyToolContext
): {
  result: unknown;
  pendingProposal?: PendingGoalChangeProposal;
} {
  const plan = ctx.basePlan ?? generatePlan(ctx.profile);

  switch (name) {
    case "get_profile_summary": {
      return {
        result: {
          monthlyIncomeInr: plan.cashFlow.monthlyIncomeInr,
          monthlyExpensesInr: plan.cashFlow.monthlyExpensesInr,
          monthlyEmiInr: plan.cashFlow.monthlyEmiInr,
          liquidAssetsInr: plan.cashFlow.liquidAssetsInr,
          dependentsCount: ctx.profile.insurance?.dependentsCount ?? 0,
          goalCount: plan.goals.length,
          goals: plan.goals.map((g) => ({
            id: g.id,
            title: g.title,
            targetTodayInr: g.targetTodayInr,
            yearsToGoal: g.yearsToGoal,
          })),
          riskProfile: plan.riskAssessment.profile,
        },
      };
    }

    case "get_plan": {
      return {
        result: {
          cashFlow: plan.cashFlow,
          totalRequiredBaseSipInr: plan.totalRequiredBaseSipInr,
          goals: plan.goals.map((g) => ({
            id: g.id,
            title: g.title,
            yearsToGoal: g.yearsToGoal,
            inflationAdjustedTargetInr: g.inflationAdjustedTargetInr,
            requiredMonthlySipInr: g.requiredMonthlySipInr,
            requiredStepUpInitialSipInr: g.requiredStepUpInitialSipInr,
          })),
          retirement: plan.retirement
            ? {
                retirementAge: plan.retirement.retirementAge,
                requiredCorpusInr: plan.retirement.requiredCorpusInr,
                requiredMonthlySipInr: plan.retirement.requiredMonthlySipInr,
              }
            : null,
          prioritizedActions: plan.prioritizedActions.slice(0, 6),
          statusFlags: plan.statusFlags,
        },
      };
    }

    case "run_what_if": {
      const parsed = runWhatIfArgsSchema.parse(rawArgs);
      const diff = runWhatIf(plan, parsed);
      return {
        result: {
          before: diff.before,
          after: diff.after,
          summaryDeltas: diff.summaryDeltas,
          goalDiffs: diff.goalDiffs,
          retirementDiff: diff.retirementDiff,
        },
      };
    }

    case "run_life_event": {
      const parsed = runLifeEventArgsSchema.parse(rawArgs);
      const preset = PRESET_EVENT_DEFAULTS[parsed.type as PresetLifeEventType];
      const sim = simulateExploration({
        basePlan: plan,
        events: [
          {
            ...preset,
            id: `tool-${parsed.type.toLowerCase()}`,
            durationMonths: parsed.durationMonths ?? preset.durationMonths,
            oneTimeCostInr: parsed.oneTimeCostInr ?? preset.oneTimeCostInr,
            monthlyExpenseDeltaInr:
              parsed.monthlyExpenseDeltaInr ?? preset.monthlyExpenseDeltaInr,
            monthlyIncomeDeltaInr:
              parsed.monthlyIncomeDeltaInr ?? preset.monthlyIncomeDeltaInr,
            incomeDeltaPct: parsed.incomeDeltaPct ?? preset.incomeDeltaPct,
          },
        ],
      });
      return {
        result: {
          eventType: parsed.type,
          summaryDeltas: sim.summaryDeltas,
          afterHealthScore: sim.afterPlan.healthScore.totalScore,
          goalImpacts: sim.goalImpacts,
        },
      };
    }

    case "get_health_score": {
      return {
        result: plan.healthScore,
      };
    }

    case "compare_scenarios": {
      const parsed = compareArgsSchema.parse(rawArgs);
      if (parsed.scenarioLabelB) {
        const simB = simulateExploration({
          basePlan: plan,
          sliders: { returnShiftPct: 0 },
        });
        return {
          result: comparePlans({
            planA: plan,
            labelA: "Baseline Plan",
            planB: simB.afterPlan,
            labelB: parsed.scenarioLabelB,
          }),
        };
      }
      const rentVsBuy = buildRentVsBuyComparison({
        basePlan: plan,
        homeBudgetInr: parsed.homeBudgetInr,
        monthlyRentInr: parsed.monthlyRentInr,
      });
      return {
        result: {
          planALabel: rentVsBuy.planA.label,
          planBLabel: rentVsBuy.planB.label,
          planASurplusInr: rentVsBuy.planA.cashFlow.monthlySurplusInr,
          planBSurplusInr: rentVsBuy.planB.cashFlow.monthlySurplusInr,
          planANetWorth5_10_20: {
            y5: rentVsBuy.planA.netWorthAtHorizons.y5.netWorthInr,
            y10: rentVsBuy.planA.netWorthAtHorizons.y10.netWorthInr,
            y20: rentVsBuy.planA.netWorthAtHorizons.y20.netWorthInr,
          },
          planBNetWorth5_10_20: {
            y5: rentVsBuy.planB.netWorthAtHorizons.y5.netWorthInr,
            y10: rentVsBuy.planB.netWorthAtHorizons.y10.netWorthInr,
            y20: rentVsBuy.planB.netWorthAtHorizons.y20.netWorthInr,
          },
          deltasBMinusA: rentVsBuy.deltasBMinusA,
        },
      };
    }

    case "explain_assumptions": {
      return {
        result: {
          disclaimer: "Projections are estimates, not guaranteed returns.",
          assumptions: plan.assumptions,
        },
      };
    }

    case "propose_goal_change": {
      const parsed = proposeGoalArgsSchema.parse(rawArgs);
      const targetGoal =
        plan.goals.find((g) => g.id === parsed.goalId) ?? plan.goals[0];
      if (!targetGoal) {
        return { result: { error: "NO_GOALS_FOUND" } };
      }
      const nextYears = parsed.newYearsToGoal ?? targetGoal.yearsToGoal;
      const nextTarget = parsed.newTargetTodayInr ?? targetGoal.targetTodayInr;

      const whatIf = runWhatIf(plan, {
        goalOverrides: [
          {
            goalId: targetGoal.id,
            targetTodayInr: nextTarget,
            yearsToGoal: nextYears,
            paused: parsed.paused,
          },
        ],
      });
      const timelinePreview = rescheduleGoalOnTimeline({
        basePlan: plan,
        goalId: targetGoal.id,
        newYearsToGoal: nextYears,
      });
      const updatedGoal =
        whatIf.afterPlan.goals.find((g) => g.id === targetGoal.id) ??
        timelinePreview.movedGoalAfter;

      const proposal: PendingGoalChangeProposal = {
        requiresConfirmation: true,
        proposalId: `prop-${targetGoal.id}-${Date.now()}`,
        goalId: targetGoal.id,
        goalTitle: targetGoal.title,
        newTargetTodayInr: parsed.newTargetTodayInr,
        newYearsToGoal: parsed.newYearsToGoal,
        paused: parsed.paused,
        before: {
          targetTodayInr: targetGoal.targetTodayInr,
          yearsToGoal: targetGoal.yearsToGoal,
          requiredBaseSipInr: targetGoal.requiredMonthlySipInr.base,
        },
        after: {
          targetTodayInr: updatedGoal.targetTodayInr,
          yearsToGoal: updatedGoal.yearsToGoal,
          requiredBaseSipInr: updatedGoal.requiredMonthlySipInr.base,
          requiredLowSipInr: updatedGoal.requiredMonthlySipInr.low,
          requiredHighSipInr: updatedGoal.requiredMonthlySipInr.high,
        },
      };

      return {
        result: proposal,
        pendingProposal: proposal,
      };
    }

    default:
      return { result: { error: `UNKNOWN_TOOL:${name}` } };
  }
}
