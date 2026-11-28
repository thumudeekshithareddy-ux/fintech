import { roundInr, sanitizeNumber } from "./assumptions";
import type {
  CashFlowMetrics,
  DebtItemInput,
  FinanceAssumptions,
  FinanceStatusFlag,
  FundingStatus,
  GoalCalculationResult,
  InsuranceGapSummary,
  InsuranceInput,
  PrioritizedActionItem,
  PriorityTier,
  RetirementCalculationResult,
} from "./types";

const EMERGENCY_CATCHUP_MONTHS = 12;
const HIGH_INTEREST_DEBT_TARGET_MONTHS = 12;

export function assessInsuranceGaps(params: {
  annualIncomeInr: number;
  insurance?: InsuranceInput;
  assumptions: FinanceAssumptions;
  flags: FinanceStatusFlag[];
}): InsuranceGapSummary {
  const { annualIncomeInr, insurance, assumptions, flags } = params;
  const dependentsCount = sanitizeNumber(insurance?.dependentsCount, {
    fallback: 0,
    min: 0,
    max: 20,
    flags,
  });
  const adultsCount = sanitizeNumber(insurance?.adultsCount, {
    fallback: 1,
    min: 1,
    max: 10,
    flags,
  });
  const existingTermLifeCoverInr = sanitizeNumber(
    insurance?.existingTermLifeCoverInr,
    { fallback: 0, min: 0, flags }
  );
  const existingHealthCoverInr = sanitizeNumber(
    insurance?.existingHealthCoverInr,
    { fallback: 0, min: 0, flags }
  );

  const recommendedTermLifeCoverInr =
    dependentsCount > 0
      ? roundInr(
          annualIncomeInr *
            assumptions.insuranceGuidelines.lifeCoverIncomeMultiple
        )
      : 0;
  const termLifeGapInr = roundInr(
    Math.max(0, recommendedTermLifeCoverInr - existingTermLifeCoverInr)
  );

  const recommendedHealthCoverInr = roundInr(
    adultsCount * assumptions.insuranceGuidelines.healthCoverPerAdultInr +
      dependentsCount *
        assumptions.insuranceGuidelines.healthCoverPerDependentInr
  );
  const healthCoverGapInr = roundInr(
    Math.max(0, recommendedHealthCoverInr - existingHealthCoverInr)
  );

  const defaultAnnualTerm =
    termLifeGapInr > 0
      ? Math.max(8_000, roundInr((termLifeGapInr / 1_000_000) * 1_200))
      : 0;
  const defaultAnnualHealth =
    healthCoverGapInr > 0
      ? Math.max(10_000, roundInr((healthCoverGapInr / 500_000) * 8_000))
      : 0;

  const annualTermPremium =
    termLifeGapInr > 0
      ? sanitizeNumber(insurance?.estimatedAnnualTermPremiumInr, {
          fallback: defaultAnnualTerm,
          min: 0,
          flags,
        })
      : 0;
  const annualHealthPremium =
    healthCoverGapInr > 0
      ? sanitizeNumber(insurance?.estimatedAnnualHealthPremiumInr, {
          fallback: defaultAnnualHealth,
          min: 0,
          flags,
        })
      : 0;

  const estimatedMonthlyProtectionCostInr = roundInr(
    (annualTermPremium + annualHealthPremium) / 12
  );
  const hasGap = termLifeGapInr > 0 || healthCoverGapInr > 0;
  if (hasGap) {
    flags.push("INSURANCE_GAP");
  }

  return {
    recommendedTermLifeCoverInr,
    existingTermLifeCoverInr: roundInr(existingTermLifeCoverInr),
    termLifeGapInr,
    recommendedHealthCoverInr,
    existingHealthCoverInr: roundInr(existingHealthCoverInr),
    healthCoverGapInr,
    estimatedMonthlyProtectionCostInr,
    hasGap,
  };
}

interface RawPriorityCandidate {
  id: string;
  title: string;
  tier: PriorityTier;
  tierOrder: 1 | 2 | 3 | 4;
  itemPriority: number;
  requiredMonthlyInr: number;
  totalGapInr: number;
  paused?: boolean;
}

/**
 * Waterfall allocator enforcing strict hierarchy:
 * 1. Emergency fund -> 2. High-interest debt -> 3. Insurance gaps -> 4. Investing goals.
 */
export function prioritizeAndAllocate(params: {
  cashFlow: CashFlowMetrics;
  debts: DebtItemInput[];
  insuranceGaps: InsuranceGapSummary;
  goals: GoalCalculationResult[];
  retirement: RetirementCalculationResult | null;
  assumptions: FinanceAssumptions;
  flags: FinanceStatusFlag[];
}): {
  actions: PrioritizedActionItem[];
  totalRequiredBaseSipInr: number;
  totalAllocatedMonthlyInr: number;
  unallocatedMonthlySurplusInr: number;
} {
  const {
    cashFlow,
    debts,
    insuranceGaps,
    goals,
    retirement,
    assumptions,
    flags,
  } = params;

  const candidates: RawPriorityCandidate[] = [];

  // Tier 1: Emergency Fund
  if (cashFlow.emergencyFundGapInr > 0) {
    candidates.push({
      id: "tier-1-emergency-fund",
      title: "Emergency Fund (6 Months Expenses)",
      tier: "EMERGENCY_FUND",
      tierOrder: 1,
      itemPriority: 1,
      requiredMonthlyInr: Math.max(
        1,
        roundInr(cashFlow.emergencyFundGapInr / EMERGENCY_CATCHUP_MONTHS)
      ),
      totalGapInr: cashFlow.emergencyFundGapInr,
    });
  }

  // Tier 2: High-Interest Debt (avalanche: highest interest rate first)
  const highInterestDebts = debts
    .map((d) => ({
      ...d,
      outstandingInr: sanitizeNumber(d.outstandingInr, { min: 0, flags }),
      annualInterestPct: sanitizeNumber(d.annualInterestPct, {
        min: 0,
        max: 100,
        flags,
      }),
      remainingMonths: sanitizeNumber(d.remainingMonths, {
        min: 1,
        max: 480,
        flags,
      }),
    }))
    .filter(
      (d) =>
        d.outstandingInr > 0 &&
        d.annualInterestPct >= assumptions.highInterestDebtThresholdPct
    )
    .sort((a, b) => b.annualInterestPct - a.annualInterestPct);

  highInterestDebts.forEach((debt, idx) => {
    const monthsHorizon = Math.min(
      HIGH_INTEREST_DEBT_TARGET_MONTHS,
      Math.max(1, debt.remainingMonths)
    );
    candidates.push({
      id: `debt-${debt.id}`,
      title: `Prepay High-Interest Debt: ${debt.label}`,
      tier: "HIGH_INTEREST_DEBT",
      tierOrder: 2,
      itemPriority: idx + 1,
      requiredMonthlyInr: Math.max(
        1,
        roundInr(debt.outstandingInr / monthsHorizon)
      ),
      totalGapInr: roundInr(debt.outstandingInr),
    });
  });

  // Tier 3: Insurance Gaps
  if (insuranceGaps.hasGap) {
    candidates.push({
      id: "tier-3-insurance-gap",
      title: "Close Term Life & Health Insurance Gaps",
      tier: "INSURANCE_GAP",
      tierOrder: 3,
      itemPriority: 1,
      requiredMonthlyInr: Math.max(
        1,
        insuranceGaps.estimatedMonthlyProtectionCostInr
      ),
      totalGapInr: roundInr(
        insuranceGaps.termLifeGapInr + insuranceGaps.healthCoverGapInr
      ),
    });
  }

  // Tier 4: Investing Goals (ordered by user priority, then nearest horizon)
  const sortedGoals = [...goals].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.monthsToGoal - b.monthsToGoal;
  });

  for (const goal of sortedGoals) {
    candidates.push({
      id: goal.id,
      title: goal.title,
      tier: "INVESTING_GOAL",
      tierOrder: 4,
      itemPriority: goal.priority,
      requiredMonthlyInr: goal.paused ? 0 : goal.requiredMonthlySipInr.base,
      totalGapInr: goal.fundingGapInr.base,
      paused: goal.paused,
    });
  }

  if (retirement) {
    candidates.push({
      id: "retirement-corpus",
      title: "Retirement Corpus",
      tier: "INVESTING_GOAL",
      tierOrder: 4,
      itemPriority: sortedGoals.length + 1,
      requiredMonthlyInr: retirement.requiredMonthlySipInr.base,
      totalGapInr: retirement.corpusGapInr.base,
    });
  }

  let remainingSurplus = Math.max(0, cashFlow.monthlySurplusInr);
  let totalRequiredBaseSipInr = 0;
  let totalAllocatedMonthlyInr = 0;

  const actions: PrioritizedActionItem[] = candidates.map((item) => {
    if (item.paused) {
      return {
        id: item.id,
        title: item.title,
        tier: item.tier,
        tierOrder: item.tierOrder,
        itemPriority: item.itemPriority,
        requiredMonthlyInr: 0,
        allocatedMonthlyInr: 0,
        shortfallMonthlyInr: 0,
        totalGapInr: item.totalGapInr,
        fundingStatus: "PAUSED",
      };
    }

    totalRequiredBaseSipInr += item.requiredMonthlyInr;
    const allocated = roundInr(
      Math.min(remainingSurplus, item.requiredMonthlyInr)
    );
    remainingSurplus = roundInr(Math.max(0, remainingSurplus - allocated));
    totalAllocatedMonthlyInr += allocated;
    const shortfall = roundInr(
      Math.max(0, item.requiredMonthlyInr - allocated)
    );

    let fundingStatus: FundingStatus;
    if (item.requiredMonthlyInr === 0 || shortfall === 0) {
      fundingStatus = "FUNDED";
    } else if (allocated > 0) {
      fundingStatus = "PARTIALLY_FUNDED";
    } else {
      fundingStatus = "UNFUNDED";
    }

    return {
      id: item.id,
      title: item.title,
      tier: item.tier,
      tierOrder: item.tierOrder,
      itemPriority: item.itemPriority,
      requiredMonthlyInr: item.requiredMonthlyInr,
      allocatedMonthlyInr: allocated,
      shortfallMonthlyInr: shortfall,
      totalGapInr: item.totalGapInr,
      fundingStatus,
    };
  });

  if (totalRequiredBaseSipInr > Math.max(0, cashFlow.monthlySurplusInr)) {
    flags.push("SURPLUS_EXCEEDED");
  }

  return {
    actions,
    totalRequiredBaseSipInr: roundInr(totalRequiredBaseSipInr),
    totalAllocatedMonthlyInr: roundInr(totalAllocatedMonthlyInr),
    unallocatedMonthlySurplusInr: roundInr(remainingSurplus),
  };
}
