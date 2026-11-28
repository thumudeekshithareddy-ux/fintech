import {
  FINANCE_ENGINE_VERSION,
  dedupeFlags,
  resolveAssumptions,
  roundInr,
  roundPct,
  sanitizeNumber,
} from "./assumptions";
import { calculateCashFlowMetrics } from "./cashflow";
import { calculateGoalPlan } from "./goals";
import { calculateHealthScore } from "./health-score";
import { assessInsuranceGaps, prioritizeAndAllocate } from "./prioritize";
import { calculateRetirementCorpus } from "./retirement";
import { scoreRiskProfile } from "./risk";
import type {
  FinanceStatusFlag,
  FundingStatus,
  GeneratedPlan,
  GoalComparisonSnapshot,
  GoalWhatIfDiff,
  PlannerProfileInput,
  PlanSummaryMetrics,
  PrioritizedActionItem,
  WhatIfChanges,
  WhatIfDiffResult,
} from "./types";

function cloneProfileInput(profile: PlannerProfileInput): PlannerProfileInput {
  return {
    ...profile,
    debts: profile.debts ? profile.debts.map((d) => ({ ...d })) : [],
    insurance: profile.insurance ? { ...profile.insurance } : undefined,
    goals: profile.goals ? profile.goals.map((g) => ({ ...g })) : [],
    retirement: profile.retirement ? { ...profile.retirement } : undefined,
    riskQuestionnaire: profile.riskQuestionnaire
      ? { ...profile.riskQuestionnaire }
      : undefined,
    assumptionOverrides: profile.assumptionOverrides
      ? {
          ...profile.assumptionOverrides,
          returnBandsByBucket: profile.assumptionOverrides.returnBandsByBucket
            ? { ...profile.assumptionOverrides.returnBandsByBucket }
            : undefined,
        }
      : undefined,
  };
}

/**
 * Generates a complete, deterministic, assumption-transparent financial plan.
 * Never throws on edge-case inputs; instead emits explicit status flags.
 */
export function generatePlan(profile: PlannerProfileInput): GeneratedPlan {
  const inputSnapshot = cloneProfileInput(profile);
  const flags: FinanceStatusFlag[] = [];
  const assumptions = resolveAssumptions(
    inputSnapshot.assumptionOverrides,
    flags
  );

  const debts = inputSnapshot.debts ?? [];
  const monthlyEmiInr = debts.reduce(
    (sum, debt) => sum + sanitizeNumber(debt.emiInr, { min: 0, flags }),
    0
  );

  const cashFlow = calculateCashFlowMetrics({
    monthlyIncomeInr: inputSnapshot.monthlyIncomeInr,
    monthlyExpensesInr: inputSnapshot.monthlyExpensesInr,
    monthlyEmiInr,
    liquidAssetsInr: inputSnapshot.liquidAssetsInr,
    emergencyFundMonths: assumptions.emergencyFundMonths,
    highDebtToIncomeThresholdPct: assumptions.highDebtToIncomeThresholdPct,
  });
  flags.push(...cashFlow.flags);

  const riskAssessment = scoreRiskProfile(inputSnapshot.riskQuestionnaire);
  flags.push(...riskAssessment.flags);

  const insuranceGaps = assessInsuranceGaps({
    annualIncomeInr: cashFlow.monthlyIncomeInr * 12,
    insurance: inputSnapshot.insurance,
    assumptions,
    flags,
  });

  const goals = (inputSnapshot.goals ?? []).map((goal) => {
    const result = calculateGoalPlan(goal, assumptions);
    flags.push(...result.flags);
    return result;
  });

  const retirement = inputSnapshot.retirement
    ? calculateRetirementCorpus(inputSnapshot.retirement, assumptions)
    : null;
  if (retirement) {
    flags.push(...retirement.flags);
  }

  const prioritized = prioritizeAndAllocate({
    cashFlow,
    debts,
    insuranceGaps,
    goals,
    retirement,
    assumptions,
    flags,
  });

  const healthScore = calculateHealthScore({
    cashFlow,
    insuranceGaps,
    debts,
    highInterestDebtThresholdPct: assumptions.highInterestDebtThresholdPct,
    goals,
    prioritizedActions: prioritized.actions,
  });

  return {
    engineVersion: FINANCE_ENGINE_VERSION,
    inputSnapshot,
    assumptions,
    cashFlow,
    riskAssessment,
    healthScore,
    insuranceGaps,
    goals,
    retirement,
    prioritizedActions: prioritized.actions,
    totalRequiredBaseSipInr: prioritized.totalRequiredBaseSipInr,
    totalAllocatedMonthlyInr: prioritized.totalAllocatedMonthlyInr,
    unallocatedMonthlySurplusInr: prioritized.unallocatedMonthlySurplusInr,
    statusFlags: dedupeFlags(flags),
  };
}

function extractSummaryMetrics(plan: GeneratedPlan): PlanSummaryMetrics {
  return {
    monthlyIncomeInr: plan.cashFlow.monthlyIncomeInr,
    monthlyExpensesInr: plan.cashFlow.monthlyExpensesInr,
    monthlyEmiInr: plan.cashFlow.monthlyEmiInr,
    monthlySurplusInr: plan.cashFlow.monthlySurplusInr,
    savingsRatePct: plan.cashFlow.savingsRatePct,
    debtToIncomePct: plan.cashFlow.debtToIncomePct,
    healthScoreTotal: plan.healthScore.totalScore,
    totalRequiredBaseSipInr: plan.totalRequiredBaseSipInr,
    statusFlags: [...plan.statusFlags],
  };
}

function buildGoalSnapshot(
  goal: GeneratedPlan["goals"][number],
  action: PrioritizedActionItem | undefined
): GoalComparisonSnapshot {
  const fundingStatus: FundingStatus =
    action?.fundingStatus ?? (goal.paused ? "PAUSED" : "UNFUNDED");
  return {
    inflationAdjustedTargetInr: goal.inflationAdjustedTargetInr,
    requiredMonthlySipInr: { ...goal.requiredMonthlySipInr },
    requiredStepUpInitialSipInr: { ...goal.requiredStepUpInitialSipInr },
    allocatedMonthlyInr: action?.allocatedMonthlyInr ?? 0,
    shortfallMonthlyInr:
      action?.shortfallMonthlyInr ?? goal.requiredMonthlySipInr.base,
    fundingStatus,
    flags: [...goal.flags],
  };
}

/**
 * Reruns `generatePlan` with modified what-if inputs and returns exact
 * before/after diffs across summary metrics, every goal, and retirement.
 */
export function runWhatIf(
  plan: GeneratedPlan,
  changes: WhatIfChanges
): WhatIfDiffResult {
  const modified = cloneProfileInput(plan.inputSnapshot);
  const whatIfFlags: FinanceStatusFlag[] = [];

  if (changes.monthlyIncomeDeltaInr !== undefined) {
    const delta = sanitizeNumber(changes.monthlyIncomeDeltaInr, {
      min: -Number.MAX_SAFE_INTEGER,
      max: Number.MAX_SAFE_INTEGER,
      flags: whatIfFlags,
    });
    modified.monthlyIncomeInr = Math.max(0, modified.monthlyIncomeInr + delta);
  }

  if (changes.monthlyExpenseDeltaInr !== undefined) {
    const delta = sanitizeNumber(changes.monthlyExpenseDeltaInr, {
      min: -Number.MAX_SAFE_INTEGER,
      max: Number.MAX_SAFE_INTEGER,
      flags: whatIfFlags,
    });
    modified.monthlyExpensesInr = Math.max(
      0,
      modified.monthlyExpensesInr + delta
    );
  }

  if (changes.extraLiquidAssetsInr !== undefined) {
    const delta = sanitizeNumber(changes.extraLiquidAssetsInr, {
      min: -Number.MAX_SAFE_INTEGER,
      max: Number.MAX_SAFE_INTEGER,
      flags: whatIfFlags,
    });
    modified.liquidAssetsInr = Math.max(0, modified.liquidAssetsInr + delta);
  }

  if (
    changes.extraDebtEmiInr !== undefined &&
    Number.isFinite(changes.extraDebtEmiInr) &&
    changes.extraDebtEmiInr > 0
  ) {
    modified.debts = [
      ...(modified.debts ?? []),
      {
        id: "whatif-extra-emi",
        label: "Simulated EMI",
        outstandingInr: changes.extraDebtEmiInr * 36,
        emiInr: changes.extraDebtEmiInr,
        annualInterestPct: 10,
        remainingMonths: 36,
      },
    ];
  }

  if (changes.inflationPctOverride !== undefined) {
    modified.assumptionOverrides = {
      ...modified.assumptionOverrides,
      generalInflationPct: changes.inflationPctOverride,
    };
  }

  if (changes.stepUpPctOverride !== undefined) {
    modified.assumptionOverrides = {
      ...modified.assumptionOverrides,
      defaultStepUpPct: changes.stepUpPctOverride,
    };
    modified.goals = (modified.goals ?? []).map((g) => ({
      ...g,
      annualStepUpPct: changes.stepUpPctOverride,
    }));
    if (modified.retirement) {
      modified.retirement.annualStepUpPct = changes.stepUpPctOverride;
    }
  }

  if (
    changes.retirementAgeOverride !== undefined &&
    modified.retirement !== undefined
  ) {
    modified.retirement.retirementAge = changes.retirementAgeOverride;
  }

  if (changes.goalOverrides && changes.goalOverrides.length > 0) {
    const overrideMap = new Map(
      changes.goalOverrides.map((ov) => [ov.goalId, ov])
    );
    modified.goals = (modified.goals ?? []).map((goal) => {
      const ov = overrideMap.get(goal.id);
      if (!ov) return goal;
      const delay = sanitizeNumber(ov.delayYears, {
        fallback: 0,
        min: -30,
        max: 40,
        flags: whatIfFlags,
      });
      const baseYears = ov.yearsToGoal ?? goal.yearsToGoal;
      return {
        ...goal,
        targetTodayInr: ov.targetTodayInr ?? goal.targetTodayInr,
        yearsToGoal: Math.max(0, baseYears + delay),
        paused: ov.paused ?? goal.paused,
        annualStepUpPct: ov.annualStepUpPct ?? goal.annualStepUpPct,
        inflationPct: ov.inflationPct ?? goal.inflationPct,
        existingAllocatedInr: Math.max(
          0,
          (goal.existingAllocatedInr ?? 0) + (ov.extraExistingAllocatedInr ?? 0)
        ),
      };
    });
  }

  const afterPlan = generatePlan(modified);
  if (whatIfFlags.length > 0) {
    afterPlan.statusFlags = dedupeFlags([
      ...afterPlan.statusFlags,
      ...whatIfFlags,
    ]);
  }

  const beforeSummary = extractSummaryMetrics(plan);
  const afterSummary = extractSummaryMetrics(afterPlan);

  const beforeActionsById = new Map(
    plan.prioritizedActions.map((a) => [a.id, a])
  );
  const afterActionsById = new Map(
    afterPlan.prioritizedActions.map((a) => [a.id, a])
  );
  const afterGoalsById = new Map(afterPlan.goals.map((g) => [g.id, g]));

  const goalDiffs: GoalWhatIfDiff[] = plan.goals.map((beforeGoal) => {
    const afterGoal = afterGoalsById.get(beforeGoal.id) ?? beforeGoal;
    const beforeSnap = buildGoalSnapshot(
      beforeGoal,
      beforeActionsById.get(beforeGoal.id)
    );
    const afterSnap = buildGoalSnapshot(
      afterGoal,
      afterActionsById.get(afterGoal.id)
    );

    return {
      goalId: beforeGoal.id,
      title: beforeGoal.title,
      before: beforeSnap,
      after: afterSnap,
      deltas: {
        inflationAdjustedTargetDeltaInr: roundInr(
          afterSnap.inflationAdjustedTargetInr -
            beforeSnap.inflationAdjustedTargetInr
        ),
        baseRequiredSipDeltaInr: roundInr(
          afterSnap.requiredMonthlySipInr.base -
            beforeSnap.requiredMonthlySipInr.base
        ),
        lowRequiredSipDeltaInr: roundInr(
          afterSnap.requiredMonthlySipInr.low -
            beforeSnap.requiredMonthlySipInr.low
        ),
        highRequiredSipDeltaInr: roundInr(
          afterSnap.requiredMonthlySipInr.high -
            beforeSnap.requiredMonthlySipInr.high
        ),
        baseStepUpSipDeltaInr: roundInr(
          afterSnap.requiredStepUpInitialSipInr.base -
            beforeSnap.requiredStepUpInitialSipInr.base
        ),
        allocatedMonthlyDeltaInr: roundInr(
          afterSnap.allocatedMonthlyInr - beforeSnap.allocatedMonthlyInr
        ),
        shortfallMonthlyDeltaInr: roundInr(
          afterSnap.shortfallMonthlyInr - beforeSnap.shortfallMonthlyInr
        ),
      },
      statusChanged: beforeSnap.fundingStatus !== afterSnap.fundingStatus,
    };
  });

  const retirementDiff =
    plan.retirement && afterPlan.retirement
      ? {
          beforeRequiredBaseSipInr: plan.retirement.requiredMonthlySipInr.base,
          afterRequiredBaseSipInr:
            afterPlan.retirement.requiredMonthlySipInr.base,
          requiredBaseSipDeltaInr: roundInr(
            afterPlan.retirement.requiredMonthlySipInr.base -
              plan.retirement.requiredMonthlySipInr.base
          ),
          beforeCorpusBaseInr: plan.retirement.requiredCorpusInr.base,
          afterCorpusBaseInr: afterPlan.retirement.requiredCorpusInr.base,
          corpusBaseDeltaInr: roundInr(
            afterPlan.retirement.requiredCorpusInr.base -
              plan.retirement.requiredCorpusInr.base
          ),
        }
      : null;

  return {
    before: beforeSummary,
    after: afterSummary,
    summaryDeltas: {
      monthlyIncomeDeltaInr: roundInr(
        afterSummary.monthlyIncomeInr - beforeSummary.monthlyIncomeInr
      ),
      monthlyExpensesDeltaInr: roundInr(
        afterSummary.monthlyExpensesInr - beforeSummary.monthlyExpensesInr
      ),
      monthlyEmiDeltaInr: roundInr(
        afterSummary.monthlyEmiInr - beforeSummary.monthlyEmiInr
      ),
      monthlySurplusDeltaInr: roundInr(
        afterSummary.monthlySurplusInr - beforeSummary.monthlySurplusInr
      ),
      savingsRateDeltaPct: roundPct(
        afterSummary.savingsRatePct - beforeSummary.savingsRatePct
      ),
      debtToIncomeDeltaPct: roundPct(
        afterSummary.debtToIncomePct - beforeSummary.debtToIncomePct
      ),
      healthScoreDelta: roundInr(
        afterSummary.healthScoreTotal - beforeSummary.healthScoreTotal
      ),
      totalRequiredBaseSipDeltaInr: roundInr(
        afterSummary.totalRequiredBaseSipInr -
          beforeSummary.totalRequiredBaseSipInr
      ),
    },
    goalDiffs,
    retirementDiff,
    afterPlan,
  };
}
