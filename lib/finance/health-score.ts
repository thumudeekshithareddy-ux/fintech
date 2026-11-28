import { roundInr, roundPct } from "./assumptions";
import type {
  CashFlowMetrics,
  DebtItemInput,
  GoalCalculationResult,
  HealthScoreAction,
  HealthScoreBreakdown,
  HealthScoreComponent,
  HealthScoreComponentStatus,
  InsuranceGapSummary,
  PrioritizedActionItem,
} from "./types";

const MAX_COMPONENT_SCORE = 20;

function clampScore(value: number, max = MAX_COMPONENT_SCORE): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, roundInr(value)));
}

function deriveStatus(
  score: number,
  maxScore: number
): HealthScoreComponentStatus {
  const ratio = maxScore > 0 ? score / maxScore : 0;
  if (ratio >= 0.8) return "STRONG";
  if (ratio >= 0.5) return "FAIR";
  return "NEEDS_ATTENTION";
}

/**
 * Transparent 0-100 Plan Health Score across 5 equal 20-point pillars:
 * emergency fund coverage, insurance adequacy, debt load, savings rate,
 * and goal progress. Also returns the top 3 actions with exact points each adds.
 */
export function calculateHealthScore(params: {
  cashFlow: CashFlowMetrics;
  insuranceGaps: InsuranceGapSummary;
  debts?: DebtItemInput[];
  highInterestDebtThresholdPct?: number;
  goals?: GoalCalculationResult[];
  prioritizedActions: PrioritizedActionItem[];
  actualMonthlySavingInr?: number;
}): HealthScoreBreakdown {
  const {
    cashFlow,
    insuranceGaps,
    debts = [],
    highInterestDebtThresholdPct = 11,
    goals = [],
    prioritizedActions,
    actualMonthlySavingInr,
  } = params;

  // 1. Emergency Fund Coverage (0-20): 20 pts at >= 6 months covered
  const targetMonths = 6;
  const emergencyScore = clampScore(
    (cashFlow.emergencyMonthsCovered / targetMonths) * MAX_COMPONENT_SCORE
  );

  // 2. Insurance Adequacy (0-20): 10 pts term life adequacy + 10 pts health cover adequacy
  const termRatio =
    insuranceGaps.recommendedTermLifeCoverInr <= 0
      ? 1
      : Math.min(
          1,
          insuranceGaps.existingTermLifeCoverInr /
            insuranceGaps.recommendedTermLifeCoverInr
        );
  const healthRatio =
    insuranceGaps.recommendedHealthCoverInr <= 0
      ? 1
      : Math.min(
          1,
          insuranceGaps.existingHealthCoverInr /
            insuranceGaps.recommendedHealthCoverInr
        );
  const insuranceScore = clampScore(termRatio * 10 + healthRatio * 10);

  // 3. Debt Load (0-20): based on DTI (<=10% full, >=50% zero) minus high-interest penalty
  let baseDebtScore = MAX_COMPONENT_SCORE;
  if (cashFlow.debtToIncomePct > 10) {
    const ratio = Math.max(0, (50 - cashFlow.debtToIncomePct) / 40);
    baseDebtScore = ratio * MAX_COMPONENT_SCORE;
  }
  const hasHighInterestDebt = debts.some(
    (d) =>
      d.outstandingInr > 0 &&
      d.annualInterestPct >= highInterestDebtThresholdPct
  );
  const highInterestPenalty = hasHighInterestDebt ? 5 : 0;
  const debtRatioScore = clampScore(baseDebtScore - highInterestPenalty);

  // 4. Savings Rate (0-20): 20 pts at >= 30% savings rate
  const effectiveMonthlySaving =
    actualMonthlySavingInr !== undefined
      ? actualMonthlySavingInr
      : cashFlow.monthlySurplusInr;
  const effectiveSavingsRatePct =
    cashFlow.monthlyIncomeInr > 0
      ? roundPct((effectiveMonthlySaving / cashFlow.monthlyIncomeInr) * 100)
      : 0;
  const savingsRateScore =
    cashFlow.monthlyIncomeInr <= 0 || effectiveSavingsRatePct <= 0
      ? 0
      : clampScore((effectiveSavingsRatePct / 30) * MAX_COMPONENT_SCORE);

  // 5. Goal Progress (0-20): blends allocated progress toward targets + monthly SIP coverage
  const activeGoals = goals.filter(
    (g) => !g.paused && g.inflationAdjustedTargetInr > 0
  );
  const activeActions = prioritizedActions.filter(
    (item) => item.fundingStatus !== "PAUSED" && item.requiredMonthlyInr > 0
  );

  let sipCoverageRatio = 1;
  if (activeActions.length > 0) {
    const totalReq = activeActions.reduce(
      (sum, item) => sum + item.requiredMonthlyInr,
      0
    );
    const totalAlloc =
      actualMonthlySavingInr !== undefined
        ? Math.max(0, actualMonthlySavingInr)
        : activeActions.reduce(
            (sum, item) => sum + item.allocatedMonthlyInr,
            0
          );
    sipCoverageRatio = totalReq > 0 ? Math.min(1, totalAlloc / totalReq) : 1;
  }

  let corpusProgressRatio = sipCoverageRatio;
  if (activeGoals.length > 0) {
    const totalTarget = activeGoals.reduce(
      (sum, g) => sum + g.inflationAdjustedTargetInr,
      0
    );
    const totalExisting = activeGoals.reduce(
      (sum, g) =>
        sum + Math.min(g.existingAllocatedInr, g.inflationAdjustedTargetInr),
      0
    );
    corpusProgressRatio =
      totalTarget > 0 ? Math.min(1, totalExisting / totalTarget) : 1;
  }

  // Weight monthly SIP consistency heavily (75%) + starting corpus progress (25%)
  const goalCoverageScore = clampScore(
    (sipCoverageRatio * 0.75 + corpusProgressRatio * 0.25) * MAX_COMPONENT_SCORE
  );

  const totalScore = clampScore(
    emergencyScore +
      insuranceScore +
      debtRatioScore +
      savingsRateScore +
      goalCoverageScore,
    100
  );

  const components: HealthScoreComponent[] = [
    {
      id: "EMERGENCY_FUND",
      label: "Emergency Fund Coverage",
      score: emergencyScore,
      maxScore: MAX_COMPONENT_SCORE,
      status: deriveStatus(emergencyScore, MAX_COMPONENT_SCORE),
      summary: `${cashFlow.emergencyMonthsCovered} / ${targetMonths} months covered`,
    },
    {
      id: "INSURANCE_ADEQUACY",
      label: "Insurance Adequacy",
      score: insuranceScore,
      maxScore: MAX_COMPONENT_SCORE,
      status: deriveStatus(insuranceScore, MAX_COMPONENT_SCORE),
      summary: insuranceGaps.hasGap
        ? "Protection cover gap detected"
        : "Term & health cover aligned",
    },
    {
      id: "DEBT_LOAD",
      label: "Debt Load",
      score: debtRatioScore,
      maxScore: MAX_COMPONENT_SCORE,
      status: deriveStatus(debtRatioScore, MAX_COMPONENT_SCORE),
      summary: `EMI-to-income ${cashFlow.debtToIncomePct}%${hasHighInterestDebt ? " (high-interest debt active)" : ""}`,
    },
    {
      id: "SAVINGS_RATE",
      label: "Savings Rate",
      score: savingsRateScore,
      maxScore: MAX_COMPONENT_SCORE,
      status: deriveStatus(savingsRateScore, MAX_COMPONENT_SCORE),
      summary: `${Math.max(0, effectiveSavingsRatePct)}% of monthly income saved`,
    },
    {
      id: "GOAL_PROGRESS",
      label: "Goal Progress",
      score: goalCoverageScore,
      maxScore: MAX_COMPONENT_SCORE,
      status: deriveStatus(goalCoverageScore, MAX_COMPONENT_SCORE),
      summary: `${Math.round(sipCoverageRatio * 100)}% of monthly goal SIP funded`,
    },
  ];

  // Build exact +X point improvement actions by simulating bringing each lagging pillar to 20/20
  const candidateActions: HealthScoreAction[] = [
    {
      id: "action-emergency-fund",
      componentId: "EMERGENCY_FUND",
      title: "Top up your 6-month emergency cushion",
      description: `Add ₹${Math.max(0, cashFlow.emergencyFundGapInr).toLocaleString("en-IN")} to liquid emergency savings to reach 6 months of expenses.`,
      pointsGain: MAX_COMPONENT_SCORE - emergencyScore,
      projectedScoreAfter: totalScore + (MAX_COMPONENT_SCORE - emergencyScore),
    },
    {
      id: "action-insurance-adequacy",
      componentId: "INSURANCE_ADEQUACY",
      title: "Close your term life & health insurance gap",
      description:
        insuranceGaps.termLifeGapInr > 0
          ? `Add ₹${insuranceGaps.termLifeGapInr.toLocaleString("en-IN")} term life and ₹${insuranceGaps.healthCoverGapInr.toLocaleString("en-IN")} health cover.`
          : `Increase health insurance cover by ₹${insuranceGaps.healthCoverGapInr.toLocaleString("en-IN")}.`,
      pointsGain: MAX_COMPONENT_SCORE - insuranceScore,
      projectedScoreAfter: totalScore + (MAX_COMPONENT_SCORE - insuranceScore),
    },
    {
      id: "action-debt-load",
      componentId: "DEBT_LOAD",
      title: hasHighInterestDebt
        ? "Clear high-interest debt first"
        : "Bring monthly EMIs below 10% of income",
      description: hasHighInterestDebt
        ? "Paying down loans above 11% interest removes costly drag and boosts your score."
        : "Reducing EMI-to-income below 10% frees up cash flow and resilience.",
      pointsGain: MAX_COMPONENT_SCORE - debtRatioScore,
      projectedScoreAfter: totalScore + (MAX_COMPONENT_SCORE - debtRatioScore),
    },
    {
      id: "action-savings-rate",
      componentId: "SAVINGS_RATE",
      title: "Lift monthly savings rate toward 30%",
      description: `Moving from ${Math.max(0, effectiveSavingsRatePct)}% to 30% monthly savings strengthens every goal.`,
      pointsGain: MAX_COMPONENT_SCORE - savingsRateScore,
      projectedScoreAfter:
        totalScore + (MAX_COMPONENT_SCORE - savingsRateScore),
    },
    {
      id: "action-goal-progress",
      componentId: "GOAL_PROGRESS",
      title: "Fund your monthly goal SIPs consistently",
      description:
        "Bridging your monthly goal SIP gap or starting an annual step-up moves goals on track.",
      pointsGain: MAX_COMPONENT_SCORE - goalCoverageScore,
      projectedScoreAfter:
        totalScore + (MAX_COMPONENT_SCORE - goalCoverageScore),
    },
  ];

  const topActions = candidateActions
    .filter((a) => a.pointsGain > 0)
    .sort((a, b) => b.pointsGain - a.pointsGain)
    .slice(0, 3);

  return {
    totalScore,
    emergencyScore,
    insuranceScore,
    debtRatioScore,
    savingsRateScore,
    goalCoverageScore,
    components,
    topActions,
  };
}
