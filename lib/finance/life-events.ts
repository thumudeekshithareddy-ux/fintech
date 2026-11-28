import { DEFAULT_ASSUMPTIONS, roundInr, sanitizeNumber } from "./assumptions";
import {
  futureValueLumpSum,
  futureValueStepUpSip,
  inflateTarget,
  mapBand,
} from "./goals";
import { generatePlan } from "./plan";
import type {
  ExplorationSimulationResult,
  FinanceStatusFlag,
  FundingStatus,
  GeneratedPlan,
  GoalCalculationResult,
  GoalSimulationImpact,
  LifeEventSpec,
  PlannerProfileInput,
  PresetLifeEventType,
  ScenarioBand,
  TradeoffSlidersInput,
} from "./types";

const MAX_SIMULATION_MONTHS = 600; // 50-year ceiling for delay estimation

export const PRESET_EVENT_DEFAULTS: Record<
  PresetLifeEventType,
  Omit<LifeEventSpec, "id">
> = {
  RAISE: {
    type: "RAISE",
    title: "Salary / Income Raise",
    incomeDeltaPct: 15,
  },
  JOB_LOSS: {
    type: "JOB_LOSS",
    title: "Temporary Job Loss",
    durationMonths: 4,
  },
  NEW_BABY: {
    type: "NEW_BABY",
    title: "Welcoming a New Baby",
    monthlyExpenseDeltaInr: 15_000,
    oneTimeCostInr: 150_000,
    extraDependents: 1,
  },
  BUYING_HOME: {
    type: "BUYING_HOME",
    title: "Buying a Home",
    homeBudgetInr: 6_000_000,
    oneTimeCostInr: 1_200_000,
    extraDebtEmiInr: 38_000,
  },
  MARRIAGE: {
    type: "MARRIAGE",
    title: "Marriage Milestone",
    oneTimeCostInr: 800_000,
    monthlyExpenseDeltaInr: 8_000,
  },
  MEDICAL_EMERGENCY: {
    type: "MEDICAL_EMERGENCY",
    title: "Unexpected Medical Expense",
    oneTimeCostInr: 300_000,
  },
  CAREER_BREAK: {
    type: "CAREER_BREAK",
    title: "Planned Career Break / Sabbatical",
    durationMonths: 6,
    incomeDeltaPct: -100,
  },
  RELOCATING: {
    type: "RELOCATING",
    title: "Relocating to a New City",
    oneTimeCostInr: 150_000,
    monthlyExpenseDeltaInr: 12_000,
  },
  CUSTOM: {
    type: "CUSTOM",
    title: "Custom Life Event",
    monthlyIncomeDeltaInr: 0,
    monthlyExpenseDeltaInr: 0,
    oneTimeCostInr: 0,
    durationMonths: 0,
  },
};

function cloneProfile(profile: PlannerProfileInput): PlannerProfileInput {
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

function deductOneTimeShock(
  profile: PlannerProfileInput,
  costInr: number,
  label: string
) {
  if (costInr <= 0) return;
  if (profile.liquidAssetsInr >= costInr) {
    profile.liquidAssetsInr = roundInr(profile.liquidAssetsInr - costInr);
    return;
  }

  let remaining = costInr - profile.liquidAssetsInr;
  profile.liquidAssetsInr = 0;

  // Draw from existing goal allocations if liquid cash is exhausted
  profile.goals = (profile.goals ?? []).map((g) => {
    if (remaining <= 0) return g;
    const allocated = g.existingAllocatedInr ?? 0;
    const take = Math.min(allocated, remaining);
    remaining -= take;
    return { ...g, existingAllocatedInr: roundInr(allocated - take) };
  });

  // Any uncovered shock turns into a 24-month bridge loan EMI
  if (remaining > 0) {
    const bridgeEmi = roundInr(remaining / 22);
    profile.debts = [
      ...(profile.debts ?? []),
      {
        id: `shock-${Date.now()}-${Math.round(remaining)}`,
        label: `${label} Bridge Financing`,
        outstandingInr: roundInr(remaining),
        emiInr: bridgeEmi,
        annualInterestPct: 12,
        remainingMonths: 24,
      },
    ];
  }
}

/**
 * Pure deterministic transformation of a single life event onto a profile.
 */
export function applyLifeEventToProfile(
  profile: PlannerProfileInput,
  event: LifeEventSpec,
  flags: FinanceStatusFlag[] = []
): PlannerProfileInput {
  const next = cloneProfile(profile);
  const durationMonths = sanitizeNumber(event.durationMonths, {
    fallback: 0,
    min: 0,
    max: 120,
    flags,
  });
  const monthlyExpenseDelta = sanitizeNumber(event.monthlyExpenseDeltaInr, {
    fallback: 0,
    min: -10_000_000,
    max: 10_000_000,
    flags,
  });
  const monthlyIncomeDelta = sanitizeNumber(event.monthlyIncomeDeltaInr, {
    fallback: 0,
    min: -10_000_000,
    max: 10_000_000,
    flags,
  });
  const oneTimeCost = sanitizeNumber(event.oneTimeCostInr, {
    fallback: 0,
    min: 0,
    max: 500_000_000,
    flags,
  });

  const existingEmi = (next.debts ?? []).reduce((s, d) => s + d.emiInr, 0);

  switch (event.type) {
    case "RAISE": {
      const pct = sanitizeNumber(event.incomeDeltaPct, {
        fallback: 15,
        min: -100,
        max: 500,
        flags,
      });
      const pctIncrease = roundInr((next.monthlyIncomeInr * pct) / 100);
      next.monthlyIncomeInr = Math.max(
        0,
        next.monthlyIncomeInr + pctIncrease + monthlyIncomeDelta
      );
      break;
    }

    case "JOB_LOSS":
    case "CAREER_BREAK": {
      const months = Math.max(
        1,
        durationMonths || (event.type === "JOB_LOSS" ? 4 : 6)
      );
      const dropPct =
        event.type === "JOB_LOSS"
          ? 100
          : Math.abs(
              sanitizeNumber(event.incomeDeltaPct, {
                fallback: 100,
                min: -100,
                max: 100,
                flags,
              })
            );
      const monthlyShortfall =
        Math.max(
          0,
          next.monthlyExpensesInr +
            existingEmi -
            next.monthlyIncomeInr * (1 - dropPct / 100)
        ) * months;
      deductOneTimeShock(next, monthlyShortfall + oneTimeCost, event.title);
      if (monthlyExpenseDelta !== 0) {
        next.monthlyExpensesInr = Math.max(
          0,
          next.monthlyExpensesInr + monthlyExpenseDelta
        );
      }
      break;
    }

    case "NEW_BABY": {
      next.monthlyExpensesInr = Math.max(
        0,
        next.monthlyExpensesInr + (monthlyExpenseDelta || 15_000)
      );
      next.insurance = {
        ...next.insurance,
        dependentsCount:
          (next.insurance?.dependentsCount ?? 0) + (event.extraDependents ?? 1),
      };
      deductOneTimeShock(next, oneTimeCost, event.title);
      break;
    }

    case "BUYING_HOME": {
      const downPayment =
        oneTimeCost > 0
          ? oneTimeCost
          : event.homeBudgetInr
            ? roundInr(event.homeBudgetInr * 0.2)
            : 1_000_000;
      deductOneTimeShock(next, downPayment, event.title);
      const newEmi =
        event.extraDebtEmiInr !== undefined
          ? sanitizeNumber(event.extraDebtEmiInr, { min: 0, flags })
          : event.homeBudgetInr
            ? roundInr(((event.homeBudgetInr * 0.8) / 100_000) * 880)
            : 35_000;
      if (newEmi > 0) {
        next.debts = [
          ...(next.debts ?? []),
          {
            id: `home-loan-${event.id}`,
            label: event.title,
            outstandingInr: roundInr((event.homeBudgetInr ?? 5_000_000) * 0.8),
            emiInr: newEmi,
            annualInterestPct: 8.75,
            remainingMonths: 240,
          },
        ];
      }
      break;
    }

    case "MARRIAGE":
    case "MEDICAL_EMERGENCY":
    case "RELOCATING": {
      deductOneTimeShock(next, oneTimeCost, event.title);
      next.monthlyExpensesInr = Math.max(
        0,
        next.monthlyExpensesInr + monthlyExpenseDelta
      );
      break;
    }

    case "CUSTOM": {
      next.monthlyIncomeInr = Math.max(
        0,
        next.monthlyIncomeInr + monthlyIncomeDelta
      );
      next.monthlyExpensesInr = Math.max(
        0,
        next.monthlyExpensesInr + monthlyExpenseDelta
      );
      if (event.extraDebtEmiInr && event.extraDebtEmiInr > 0) {
        next.debts = [
          ...(next.debts ?? []),
          {
            id: `custom-debt-${event.id}`,
            label: event.title,
            outstandingInr: roundInr(event.extraDebtEmiInr * 36),
            emiInr: event.extraDebtEmiInr,
            annualInterestPct: 11,
            remainingMonths: 36,
          },
        ];
      }
      if (durationMonths > 0 && monthlyIncomeDelta < 0) {
        deductOneTimeShock(
          next,
          Math.abs(monthlyIncomeDelta) * durationMonths + oneTimeCost,
          event.title
        );
      } else {
        deductOneTimeShock(next, oneTimeCost, event.title);
      }
      break;
    }
  }

  if (event.newGoal) {
    next.goals = [...(next.goals ?? []), { ...event.newGoal }];
  }

  return next;
}

/**
 * Estimates exact months required to reach a goal's inflation-adjusted target
 * at a given monthly saving contribution and annualized return.
 */
export function estimateMonthsToGoal(params: {
  existingAllocatedInr: number;
  monthlyContributionInr: number;
  annualStepUpPct: number;
  annualReturnPct: number;
  targetTodayInr: number;
  annualInflationPct: number;
  fallbackMonths: number;
}): number {
  const {
    existingAllocatedInr,
    monthlyContributionInr,
    annualStepUpPct,
    annualReturnPct,
    targetTodayInr,
    annualInflationPct,
    fallbackMonths,
  } = params;

  if (targetTodayInr <= 0) return 0;
  if (existingAllocatedInr >= targetTodayInr && fallbackMonths === 0) return 0;

  if (monthlyContributionInr <= 0 && existingAllocatedInr <= 0) {
    return MAX_SIMULATION_MONTHS;
  }

  const r = Math.max(0, annualReturnPct) / 100 / 12;
  const stepFactor = 1 + Math.max(0, annualStepUpPct) / 100;
  let balance = Math.max(0, existingAllocatedInr);

  for (let m = 0; m <= MAX_SIMULATION_MONTHS; m++) {
    const targetAtMonth = inflateTarget(
      targetTodayInr,
      annualInflationPct,
      m / 12
    );
    if (balance >= targetAtMonth) {
      return m;
    }
    const yearIdx = Math.floor(m / 12);
    const contrib = Math.max(0, monthlyContributionInr) * stepFactor ** yearIdx;
    balance = balance * (1 + r) + contrib;
  }

  return MAX_SIMULATION_MONTHS;
}

function shiftReturnBand(
  band: { low: number; base: number; high: number },
  shiftPct: number
) {
  const low = Math.max(0, Math.min(25, band.low + shiftPct));
  const base = Math.max(low, Math.min(25, band.base + shiftPct));
  const high = Math.max(base, Math.min(28, band.high + shiftPct));
  return { low, base, high };
}

function applySlidersToProfile(
  profile: PlannerProfileInput,
  sliders: TradeoffSlidersInput
): PlannerProfileInput {
  const next = cloneProfile(profile);

  if (sliders.retirementAge !== undefined && next.retirement) {
    next.retirement.retirementAge = Math.max(
      next.retirement.currentAge + 1,
      Math.min(80, Math.round(sliders.retirementAge))
    );
  }

  if (sliders.homeBudgetInr !== undefined && sliders.homeBudgetInr > 0) {
    const homeGoalIdx = (next.goals ?? []).findIndex((g) =>
      /home|house|flat|down/i.test(g.title)
    );
    if (homeGoalIdx >= 0) {
      next.goals = (next.goals ?? []).map((g, idx) =>
        idx === homeGoalIdx
          ? { ...g, targetTodayInr: sliders.homeBudgetInr! }
          : g
      );
    } else if ((next.goals ?? []).length > 0) {
      next.goals = (next.goals ?? []).map((g, idx) =>
        idx === 0 ? { ...g, targetTodayInr: sliders.homeBudgetInr! } : g
      );
    }
  }

  if (sliders.monthlySavingInr !== undefined) {
    const desiredSurplus = Math.max(0, sliders.monthlySavingInr);
    const currentEmis = (next.debts ?? []).reduce((s, d) => s + d.emiInr, 0);
    // Adjust discretionary expenses or income to model the chosen monthly saving capacity
    const neededIncome = next.monthlyExpensesInr + currentEmis + desiredSurplus;
    if (neededIncome >= next.monthlyIncomeInr) {
      next.monthlyIncomeInr = roundInr(neededIncome);
    } else {
      next.monthlyExpensesInr = Math.max(
        0,
        roundInr(next.monthlyIncomeInr - currentEmis - desiredSurplus)
      );
    }
  }

  if (sliders.returnShiftPct !== undefined && sliders.returnShiftPct !== 0) {
    const shift = sliders.returnShiftPct;
    const baseBands =
      next.assumptionOverrides?.returnBandsByBucket ??
      DEFAULT_ASSUMPTIONS.returnBandsByBucket;

    next.assumptionOverrides = {
      ...next.assumptionOverrides,
      returnBandsByBucket: {
        SHORT_TERM: shiftReturnBand(
          baseBands.SHORT_TERM ??
            DEFAULT_ASSUMPTIONS.returnBandsByBucket.SHORT_TERM,
          shift
        ),
        MEDIUM_TERM: shiftReturnBand(
          baseBands.MEDIUM_TERM ??
            DEFAULT_ASSUMPTIONS.returnBandsByBucket.MEDIUM_TERM,
          shift
        ),
        LONG_TERM: shiftReturnBand(
          baseBands.LONG_TERM ??
            DEFAULT_ASSUMPTIONS.returnBandsByBucket.LONG_TERM,
          shift
        ),
      },
    };
  }

  return next;
}

function buildGoalImpact(
  beforeGoal: GoalCalculationResult,
  afterGoal: GoalCalculationResult,
  beforeAlloc: number,
  afterAlloc: number,
  beforeStatus: FundingStatus,
  afterStatus: FundingStatus
): GoalSimulationImpact {
  const beforeMonths = beforeGoal.monthsToGoal;

  const afterEstimatedMonthsToGoal: ScenarioBand<number> = beforeGoal.paused
    ? { low: beforeMonths, base: beforeMonths, high: beforeMonths }
    : mapBand(afterGoal.returnBandUsedPct, (r) =>
        estimateMonthsToGoal({
          existingAllocatedInr: afterGoal.existingAllocatedInr,
          monthlyContributionInr: afterAlloc,
          annualStepUpPct: afterGoal.annualStepUpPctUsed,
          annualReturnPct: r,
          targetTodayInr: afterGoal.targetTodayInr,
          annualInflationPct: afterGoal.inflationPctUsed,
          fallbackMonths: afterGoal.monthsToGoal,
        })
      );

  const movesByMonths: ScenarioBand<number> = mapBand(
    afterEstimatedMonthsToGoal,
    (m) => roundInr(m - beforeMonths)
  );

  const beforeMonthlyShortfallInr: ScenarioBand<number> = mapBand(
    beforeGoal.requiredMonthlySipInr,
    (req) => roundInr(Math.max(0, req - beforeAlloc))
  );
  const afterMonthlyShortfallInr: ScenarioBand<number> = mapBand(
    afterGoal.requiredMonthlySipInr,
    (req) => roundInr(Math.max(0, req - afterAlloc))
  );

  const afterCorpusShortfallAtTargetInr: ScenarioBand<number> = mapBand(
    afterGoal.returnBandUsedPct,
    (r) => {
      const projected =
        futureValueLumpSum(
          afterGoal.existingAllocatedInr,
          r,
          afterGoal.monthsToGoal
        ) +
        futureValueStepUpSip(
          afterAlloc,
          afterGoal.annualStepUpPctUsed,
          r,
          afterGoal.monthsToGoal
        );
      return roundInr(
        Math.max(0, afterGoal.inflationAdjustedTargetInr - projected)
      );
    }
  );

  return {
    goalId: beforeGoal.id,
    title: beforeGoal.title,
    beforeMonthsToGoal: beforeMonths,
    afterEstimatedMonthsToGoal,
    movesByMonths,
    beforeRequiredMonthlySipInr: { ...beforeGoal.requiredMonthlySipInr },
    afterRequiredMonthlySipInr: { ...afterGoal.requiredMonthlySipInr },
    beforeAllocatedMonthlyInr: beforeAlloc,
    afterAllocatedMonthlyInr: afterAlloc,
    beforeMonthlyShortfallInr,
    afterMonthlyShortfallInr,
    afterCorpusShortfallAtTargetInr,
    fundingStatusBefore: beforeStatus,
    fundingStatusAfter: afterStatus,
  };
}

/**
 * Deterministically applies any combination of life events and trade-off sliders,
 * reruns `generatePlan()`, and computes before/after impacts (months moved & INR ranges)
 * for every goal and retirement.
 */
export function simulateExploration(params: {
  basePlan: GeneratedPlan;
  events?: LifeEventSpec[];
  sliders?: TradeoffSlidersInput;
}): ExplorationSimulationResult {
  const { basePlan, events = [], sliders = {} } = params;
  const flags: FinanceStatusFlag[] = [];

  let modified = cloneProfile(basePlan.inputSnapshot);
  for (const event of events) {
    modified = applyLifeEventToProfile(modified, event, flags);
  }
  modified = applySlidersToProfile(modified, sliders);

  const afterPlan = generatePlan(modified);

  const beforeActions = new Map(
    basePlan.prioritizedActions.map((a) => [a.id, a])
  );
  const afterActions = new Map(
    afterPlan.prioritizedActions.map((a) => [a.id, a])
  );
  const afterGoalsById = new Map(afterPlan.goals.map((g) => [g.id, g]));

  // When the user explicitly increases the Monthly Saving slider beyond all required
  // baseline allocations, distribute extra monthly saving across active goals so
  // users see exact goal acceleration ("moves earlier by X months").
  const extraSliderAllocByGoal = new Map<string, number>();
  if (
    sliders.monthlySavingInr !== undefined &&
    sliders.monthlySavingInr > basePlan.totalAllocatedMonthlyInr &&
    afterPlan.unallocatedMonthlySurplusInr > 0
  ) {
    const activeGoals = afterPlan.goals.filter(
      (g) => !g.paused && g.requiredMonthlySipInr.base > 0
    );
    const totalActiveReq = activeGoals.reduce(
      (s, g) => s + g.requiredMonthlySipInr.base,
      0
    );
    if (totalActiveReq > 0) {
      for (const g of activeGoals) {
        const share = g.requiredMonthlySipInr.base / totalActiveReq;
        extraSliderAllocByGoal.set(
          g.id,
          roundInr(afterPlan.unallocatedMonthlySurplusInr * share)
        );
      }
    }
  }

  const goalImpacts: GoalSimulationImpact[] = basePlan.goals.map((bg) => {
    const ag = afterGoalsById.get(bg.id) ?? bg;
    const bAct = beforeActions.get(bg.id);
    const aAct = afterActions.get(ag.id);
    const extraAlloc = extraSliderAllocByGoal.get(ag.id) ?? 0;

    return buildGoalImpact(
      bg,
      ag,
      bAct?.allocatedMonthlyInr ?? 0,
      (aAct?.allocatedMonthlyInr ?? 0) + extraAlloc,
      bAct?.fundingStatus ?? "UNFUNDED",
      aAct?.fundingStatus ?? "UNFUNDED"
    );
  });

  // Also include any brand-new goals added by life events
  const existingIds = new Set(basePlan.goals.map((g) => g.id));
  for (const ag of afterPlan.goals) {
    if (!existingIds.has(ag.id)) {
      const aAct = afterActions.get(ag.id);
      goalImpacts.push(
        buildGoalImpact(
          ag,
          ag,
          0,
          aAct?.allocatedMonthlyInr ?? 0,
          "UNFUNDED",
          aAct?.fundingStatus ?? "UNFUNDED"
        )
      );
    }
  }

  const retirementImpact =
    basePlan.retirement && afterPlan.retirement
      ? {
          beforeAge: basePlan.retirement.retirementAge,
          afterAge: afterPlan.retirement.retirementAge,
          beforeRequiredSipBaseInr:
            basePlan.retirement.requiredMonthlySipInr.base,
          afterRequiredSipBaseInr:
            afterPlan.retirement.requiredMonthlySipInr.base,
          sipDeltaBaseInr: roundInr(
            afterPlan.retirement.requiredMonthlySipInr.base -
              basePlan.retirement.requiredMonthlySipInr.base
          ),
          beforeCorpusBaseInr: basePlan.retirement.requiredCorpusInr.base,
          afterCorpusBaseInr: afterPlan.retirement.requiredCorpusInr.base,
          corpusDeltaBaseInr: roundInr(
            afterPlan.retirement.requiredCorpusInr.base -
              basePlan.retirement.requiredCorpusInr.base
          ),
        }
      : null;

  return {
    beforePlan: basePlan,
    afterPlan,
    appliedEvents: events,
    appliedSliders: sliders,
    summaryDeltas: {
      monthlyIncomeDeltaInr: roundInr(
        afterPlan.cashFlow.monthlyIncomeInr - basePlan.cashFlow.monthlyIncomeInr
      ),
      monthlyExpensesDeltaInr: roundInr(
        afterPlan.cashFlow.monthlyExpensesInr -
          basePlan.cashFlow.monthlyExpensesInr
      ),
      monthlyEmiDeltaInr: roundInr(
        afterPlan.cashFlow.monthlyEmiInr - basePlan.cashFlow.monthlyEmiInr
      ),
      monthlySurplusDeltaInr: roundInr(
        afterPlan.cashFlow.monthlySurplusInr -
          basePlan.cashFlow.monthlySurplusInr
      ),
      healthScoreDelta: roundInr(
        afterPlan.healthScore.totalScore - basePlan.healthScore.totalScore
      ),
      emergencyGapDeltaInr: roundInr(
        afterPlan.cashFlow.emergencyFundGapInr -
          basePlan.cashFlow.emergencyFundGapInr
      ),
    },
    goalImpacts,
    retirementImpact,
  };
}
