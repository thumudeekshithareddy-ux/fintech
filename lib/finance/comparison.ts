import { roundInr } from "./assumptions";
import { futureValueLumpSum, futureValueStepUpSip, mapBand } from "./goals";
import { estimateMonthsToGoal, simulateExploration } from "./life-events";
import { generatePlan } from "./plan";
import type {
  DebtItemInput,
  GeneratedPlan,
  GoalCompletionSummary,
  NetWorthHorizonSnapshot,
  PlanComparisonColumn,
  PlanComparisonResult,
  PlannerProfileInput,
  ScenarioBand,
  TimelineGoalMoveResult,
} from "./types";

/**
 * Computes remaining debt principal after `monthsElapsed` months of standard amortization.
 */
export function estimateRemainingDebtPrincipal(
  debt: DebtItemInput,
  monthsElapsed: number
): number {
  if (debt.outstandingInr <= 0 || monthsElapsed >= debt.remainingMonths) {
    return 0;
  }
  const r = Math.max(0, debt.annualInterestPct) / 100 / 12;
  let balance = debt.outstandingInr;

  for (let m = 0; m < monthsElapsed; m++) {
    const interest = balance * r;
    const principalPaid = Math.max(0, debt.emiInr - interest);
    balance = Math.max(0, balance - principalPaid);
    if (balance === 0) break;
  }
  return roundInr(balance);
}

/**
 * Projects deterministic net worth (Low / Base / High) at a future year horizon.
 */
export function projectNetWorthAtYear(params: {
  plan: GeneratedPlan;
  years: 5 | 10 | 20;
  propertyValueTodayInr?: number;
  propertyAppreciationBandPct?: ScenarioBand<number>;
}): NetWorthHorizonSnapshot {
  const {
    plan,
    years,
    propertyValueTodayInr = 0,
    propertyAppreciationBandPct = { low: 4, base: 6, high: 8 },
  } = params;

  const months = years * 12;
  const bands = plan.assumptions.returnBandsByBucket;

  // Existing financial assets = liquid cash + goal existing + retirement existing
  const goalExisting = plan.goals.reduce(
    (s, g) => s + g.existingAllocatedInr,
    0
  );
  const retirementExisting = plan.retirement?.existingRetirementCorpusInr ?? 0;
  const startingFinancialAssets =
    plan.cashFlow.liquidAssetsInr + goalExisting + retirementExisting;

  // Ongoing monthly wealth building = positive surplus invested (allocated + unallocated positive surplus)
  const monthlyInvestableSurplus = Math.max(0, plan.cashFlow.monthlySurplusInr);

  const financialAssets: ScenarioBand<number> = {
    low: roundInr(
      futureValueLumpSum(
        startingFinancialAssets,
        bands.MEDIUM_TERM.low,
        months
      ) +
        futureValueStepUpSip(
          monthlyInvestableSurplus,
          plan.assumptions.defaultStepUpPct,
          bands.MEDIUM_TERM.low,
          months
        )
    ),
    base: roundInr(
      futureValueLumpSum(
        startingFinancialAssets,
        bands.MEDIUM_TERM.base,
        months
      ) +
        futureValueStepUpSip(
          monthlyInvestableSurplus,
          plan.assumptions.defaultStepUpPct,
          bands.MEDIUM_TERM.base,
          months
        )
    ),
    high: roundInr(
      futureValueLumpSum(
        startingFinancialAssets,
        bands.MEDIUM_TERM.high,
        months
      ) +
        futureValueStepUpSip(
          monthlyInvestableSurplus,
          plan.assumptions.defaultStepUpPct,
          bands.MEDIUM_TERM.high,
          months
        )
    ),
  };

  const propertyAssets: ScenarioBand<number> =
    propertyValueTodayInr > 0
      ? mapBand(propertyAppreciationBandPct, (pct) =>
          roundInr(futureValueLumpSum(propertyValueTodayInr, pct, months))
        )
      : { low: 0, base: 0, high: 0 };

  const assetsInr: ScenarioBand<number> = {
    low: financialAssets.low + propertyAssets.low,
    base: financialAssets.base + propertyAssets.base,
    high: financialAssets.high + propertyAssets.high,
  };

  const remainingDebtInr = roundInr(
    (plan.inputSnapshot.debts ?? []).reduce(
      (sum, d) => sum + estimateRemainingDebtPrincipal(d, months),
      0
    )
  );

  return {
    years,
    assetsInr,
    remainingDebtInr,
    netWorthInr: {
      low: roundInr(assetsInr.low - remainingDebtInr),
      base: roundInr(assetsInr.base - remainingDebtInr),
      high: roundInr(assetsInr.high - remainingDebtInr),
    },
  };
}

function buildComparisonColumn(params: {
  label: string;
  plan: GeneratedPlan;
  baseYear: number;
  propertyValueTodayInr?: number;
  extraNotes?: string[];
}): PlanComparisonColumn {
  const {
    label,
    plan,
    baseYear,
    propertyValueTodayInr = 0,
    extraNotes = [],
  } = params;
  const actionsById = new Map(plan.prioritizedActions.map((a) => [a.id, a]));

  const goalCompletions: GoalCompletionSummary[] = plan.goals.map((g) => {
    const action = actionsById.get(g.id);
    const alloc = action?.allocatedMonthlyInr ?? 0;

    const estimatedMonthsToReach: ScenarioBand<number> = g.paused
      ? { low: g.monthsToGoal, base: g.monthsToGoal, high: g.monthsToGoal }
      : mapBand(g.returnBandUsedPct, (r) =>
          estimateMonthsToGoal({
            existingAllocatedInr: g.existingAllocatedInr,
            monthlyContributionInr: alloc,
            annualStepUpPct: g.annualStepUpPctUsed,
            annualReturnPct: r,
            targetTodayInr: g.targetTodayInr,
            annualInflationPct: g.inflationPctUsed,
            fallbackMonths: g.monthsToGoal,
          })
        );

    return {
      goalId: g.id,
      title: g.title,
      targetYears: g.yearsToGoal,
      completionYearCalendar: roundInr(
        baseYear + estimatedMonthsToReach.base / 12
      ),
      estimatedMonthsToReach,
      requiredMonthlySipInr: { ...g.requiredMonthlySipInr },
      fundingStatus: action?.fundingStatus ?? "UNFUNDED",
    };
  });

  return {
    label,
    plan,
    cashFlow: plan.cashFlow,
    goalCompletions,
    netWorthAtHorizons: {
      y5: projectNetWorthAtYear({
        plan,
        years: 5,
        propertyValueTodayInr,
      }),
      y10: projectNetWorthAtYear({
        plan,
        years: 10,
        propertyValueTodayInr,
      }),
      y20: projectNetWorthAtYear({
        plan,
        years: 20,
        propertyValueTodayInr,
      }),
    },
    assumptions: plan.assumptions,
    extraNotes,
  };
}

/**
 * Deterministic side-by-side Plan A vs Plan B comparison across monthly cash flow,
 * goal completion dates, net worth at 5/10/20 years (low/base/high), and assumptions.
 */
export function comparePlans(params: {
  planA: GeneratedPlan;
  labelA: string;
  propertyValueAInr?: number;
  notesA?: string[];
  planB: GeneratedPlan;
  labelB: string;
  propertyValueBInr?: number;
  notesB?: string[];
  baseYear?: number;
}): PlanComparisonResult {
  const baseYear = params.baseYear ?? 2026;
  const colA = buildComparisonColumn({
    label: params.labelA,
    plan: params.planA,
    baseYear,
    propertyValueTodayInr: params.propertyValueAInr,
    extraNotes: params.notesA,
  });
  const colB = buildComparisonColumn({
    label: params.labelB,
    plan: params.planB,
    baseYear,
    propertyValueTodayInr: params.propertyValueBInr,
    extraNotes: params.notesB,
  });

  const bandDelta = (
    a: ScenarioBand<number>,
    b: ScenarioBand<number>
  ): ScenarioBand<number> => ({
    low: roundInr(b.low - a.low),
    base: roundInr(b.base - a.base),
    high: roundInr(b.high - a.high),
  });

  return {
    baseYear,
    planA: colA,
    planB: colB,
    deltasBMinusA: {
      monthlySurplusDeltaInr: roundInr(
        colB.cashFlow.monthlySurplusInr - colA.cashFlow.monthlySurplusInr
      ),
      healthScoreDelta: roundInr(
        colB.plan.healthScore.totalScore - colA.plan.healthScore.totalScore
      ),
      netWorth5YrDeltaInr: bandDelta(
        colA.netWorthAtHorizons.y5.netWorthInr,
        colB.netWorthAtHorizons.y5.netWorthInr
      ),
      netWorth10YrDeltaInr: bandDelta(
        colA.netWorthAtHorizons.y10.netWorthInr,
        colB.netWorthAtHorizons.y10.netWorthInr
      ),
      netWorth20YrDeltaInr: bandDelta(
        colA.netWorthAtHorizons.y20.netWorthInr,
        colB.netWorthAtHorizons.y20.netWorthInr
      ),
    },
  };
}

/**
 * Builds an illustrative "Rent & Invest vs. Buy a Home" side-by-side comparison
 * grounded in the user's actual financial profile.
 */
export function buildRentVsBuyComparison(params: {
  basePlan: GeneratedPlan;
  homeBudgetInr?: number;
  monthlyRentInr?: number;
  baseYear?: number;
}): PlanComparisonResult {
  const homeBudgetInr = Math.max(500_000, params.homeBudgetInr ?? 6_000_000);
  const monthlyRentInr = Math.max(0, params.monthlyRentInr ?? 28_000);
  const downPaymentInr = roundInr(homeBudgetInr * 0.2);
  const loanPrincipalInr = roundInr(homeBudgetInr * 0.8);
  const annualHomeLoanPct = 8.75;
  const r = annualHomeLoanPct / 100 / 12;
  const n = 240;
  const homeLoanEmi = roundInr(
    (loanPrincipalInr * (r * (1 + r) ** n)) / ((1 + r) ** n - 1)
  );

  // Plan A: Rent & Invest (adds rent to monthly expenses, keeps down-payment capital invested)
  const rentInput: PlannerProfileInput = {
    ...params.basePlan.inputSnapshot,
    monthlyExpensesInr:
      params.basePlan.inputSnapshot.monthlyExpensesInr + monthlyRentInr,
  };
  const rentPlan = generatePlan(rentInput);

  // Plan B: Buy a Home (20% down payment from liquid/goal savings + 20-year home loan EMI)
  const buySim = simulateExploration({
    basePlan: params.basePlan,
    events: [
      {
        id: "preset-buy-home",
        type: "BUYING_HOME",
        title: "Buy Home",
        homeBudgetInr,
        oneTimeCostInr: downPaymentInr,
        extraDebtEmiInr: homeLoanEmi,
      },
    ],
  });

  return comparePlans({
    planA: rentPlan,
    labelA: "Plan A: Rent & Invest",
    propertyValueAInr: 0,
    notesA: [
      `Adds ₹${monthlyRentInr.toLocaleString("en-IN")}/mo rent`,
      "Keeps capital liquid & compounding in financial assets",
    ],
    planB: buySim.afterPlan,
    labelB: "Plan B: Buy a Home",
    propertyValueBInr: homeBudgetInr,
    notesB: [
      `20% down payment ₹${downPaymentInr.toLocaleString("en-IN")}`,
      `80% loan EMI ₹${homeLoanEmi.toLocaleString("en-IN")}/mo @ ${annualHomeLoanPct}% (20 yrs)`,
      "Includes estimated home equity growth (4% / 6% / 8%)",
    ],
    baseYear: params.baseYear ?? 2026,
  });
}

/**
 * Reschedules a single goal on the interactive timeline and recalculates its
 * required SIP plus the ripple impact on every other goal.
 */
export function rescheduleGoalOnTimeline(params: {
  basePlan: GeneratedPlan;
  goalId: string;
  newYearsToGoal: number;
}): TimelineGoalMoveResult {
  const clampedYears = Math.max(
    0.5,
    Math.min(40, Math.round(params.newYearsToGoal * 2) / 2)
  );

  const modifiedProfile: PlannerProfileInput = {
    ...params.basePlan.inputSnapshot,
    goals: (params.basePlan.inputSnapshot.goals ?? []).map((g) =>
      g.id === params.goalId ? { ...g, yearsToGoal: clampedYears } : g
    ),
  };

  const sim = simulateExploration({
    basePlan: generatePlan(modifiedProfile),
  });
  // Compare against the original basePlan cleanly
  const updatedPlan = sim.afterPlan;
  const baselineActions = new Map(
    params.basePlan.prioritizedActions.map((a) => [a.id, a])
  );
  const afterActions = new Map(
    updatedPlan.prioritizedActions.map((a) => [a.id, a])
  );

  const movedGoalAfter =
    updatedPlan.goals.find((g) => g.id === params.goalId) ??
    updatedPlan.goals[0]!;

  const otherGoalImpacts = params.basePlan.goals
    .filter((bg) => bg.id !== params.goalId)
    .map((bg) => {
      const ag = updatedPlan.goals.find((g) => g.id === bg.id) ?? bg;
      const bAct = baselineActions.get(bg.id);
      const aAct = afterActions.get(ag.id);
      const beforeAlloc = bAct?.allocatedMonthlyInr ?? 0;
      const afterAlloc = aAct?.allocatedMonthlyInr ?? 0;

      const afterMonths = mapBand(ag.returnBandUsedPct, (r) =>
        estimateMonthsToGoal({
          existingAllocatedInr: ag.existingAllocatedInr,
          monthlyContributionInr: afterAlloc,
          annualStepUpPct: ag.annualStepUpPctUsed,
          annualReturnPct: r,
          targetTodayInr: ag.targetTodayInr,
          annualInflationPct: ag.inflationPctUsed,
          fallbackMonths: ag.monthsToGoal,
        })
      );

      return {
        goalId: bg.id,
        title: bg.title,
        beforeMonthsToGoal: bg.monthsToGoal,
        afterEstimatedMonthsToGoal: afterMonths,
        movesByMonths: mapBand(afterMonths, (m) =>
          roundInr(m - bg.monthsToGoal)
        ),
        beforeRequiredMonthlySipInr: { ...bg.requiredMonthlySipInr },
        afterRequiredMonthlySipInr: { ...ag.requiredMonthlySipInr },
        beforeAllocatedMonthlyInr: beforeAlloc,
        afterAllocatedMonthlyInr: afterAlloc,
        beforeMonthlyShortfallInr: mapBand(bg.requiredMonthlySipInr, (req) =>
          roundInr(Math.max(0, req - beforeAlloc))
        ),
        afterMonthlyShortfallInr: mapBand(ag.requiredMonthlySipInr, (req) =>
          roundInr(Math.max(0, req - afterAlloc))
        ),
        afterCorpusShortfallAtTargetInr: { low: 0, base: 0, high: 0 },
        fundingStatusBefore: bAct?.fundingStatus ?? "UNFUNDED",
        fundingStatusAfter: aAct?.fundingStatus ?? "UNFUNDED",
      };
    });

  return {
    movedGoalId: params.goalId,
    newYearsToGoal: clampedYears,
    updatedPlan,
    movedGoalAfter,
    otherGoalImpacts,
  };
}
