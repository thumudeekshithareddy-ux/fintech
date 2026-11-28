import {
  DEFAULT_ASSUMPTIONS,
  dedupeFlags,
  getInflationPctForCategory,
  inferRiskBucket,
  roundInr,
  sanitizeNumber,
  sanitizeReturnBand,
} from "./assumptions";
import type {
  FinanceAssumptions,
  FinanceStatusFlag,
  GoalCalculationResult,
  GoalInput,
  ScenarioBand,
} from "./types";

export function futureValueLumpSum(
  presentValueInr: number,
  annualReturnPct: number,
  months: number
): number {
  if (presentValueInr <= 0 || months <= 0) return Math.max(0, presentValueInr);
  const monthlyRate = annualReturnPct / 100 / 12;
  if (monthlyRate <= 0) return presentValueInr;
  return presentValueInr * (1 + monthlyRate) ** months;
}

/**
 * Future value of an ordinary end-of-month SIP.
 */
export function futureValueSip(
  monthlySipInr: number,
  annualReturnPct: number,
  months: number
): number {
  if (monthlySipInr <= 0 || months <= 0) return 0;
  const monthlyRate = annualReturnPct / 100 / 12;
  if (monthlyRate <= 0) return monthlySipInr * months;
  return monthlySipInr * (((1 + monthlyRate) ** months - 1) / monthlyRate);
}

/**
 * Future value of an ordinary end-of-month SIP that steps up annually.
 */
export function futureValueStepUpSip(
  initialMonthlySipInr: number,
  annualStepUpPct: number,
  annualReturnPct: number,
  months: number
): number {
  if (initialMonthlySipInr <= 0 || months <= 0) return 0;
  const monthlyRate = annualReturnPct / 100 / 12;
  const stepFactor = 1 + annualStepUpPct / 100;

  let corpus = 0;
  for (let m = 0; m < months; m++) {
    const yearIndex = Math.floor(m / 12);
    const contribution = initialMonthlySipInr * stepFactor ** yearIndex;
    corpus = corpus * (1 + monthlyRate) + contribution;
  }
  return corpus;
}

/**
 * Solves required fixed monthly SIP to bridge `gapInr` in `months` months.
 */
export function solveRequiredMonthlySip(
  gapInr: number,
  annualReturnPct: number,
  months: number
): number {
  if (gapInr <= 0) return 0;
  if (months <= 0) return gapInr;
  const fvPerUnit = futureValueSip(1, annualReturnPct, months);
  if (fvPerUnit <= 0) return gapInr;
  return gapInr / fvPerUnit;
}

/**
 * Solves required initial monthly SIP for an annually stepped-up SIP.
 * Because FV scales linearly with the initial SIP, FV(1) gives an exact closed divisor.
 */
export function solveRequiredStepUpSip(
  gapInr: number,
  annualStepUpPct: number,
  annualReturnPct: number,
  months: number
): number {
  if (gapInr <= 0) return 0;
  if (months <= 0) return gapInr;
  if (annualStepUpPct <= 0) {
    return solveRequiredMonthlySip(gapInr, annualReturnPct, months);
  }
  const fvPerUnit = futureValueStepUpSip(
    1,
    annualStepUpPct,
    annualReturnPct,
    months
  );
  if (fvPerUnit <= 0) return gapInr;
  return gapInr / fvPerUnit;
}

export function inflateTarget(
  targetTodayInr: number,
  annualInflationPct: number,
  years: number
): number {
  if (targetTodayInr <= 0) return 0;
  if (years <= 0) return targetTodayInr;
  return targetTodayInr * (1 + annualInflationPct / 100) ** years;
}

export function mapBand<T, U>(
  band: ScenarioBand<T>,
  fn: (value: T, key: keyof ScenarioBand<T>) => U
): ScenarioBand<U> {
  return {
    low: fn(band.low, "low"),
    base: fn(band.base, "base"),
    high: fn(band.high, "high"),
  };
}

/**
 * Computes inflation-adjusted goal target, existing corpus growth, gaps,
 * fixed monthly SIP, and step-up SIP across low / base / high scenarios.
 */
export function calculateGoalPlan(
  input: GoalInput,
  assumptions: FinanceAssumptions = DEFAULT_ASSUMPTIONS
): GoalCalculationResult {
  const flags: FinanceStatusFlag[] = [];

  const targetTodayInr = sanitizeNumber(input.targetTodayInr, {
    min: 0,
    flags,
  });
  const yearsToGoal = sanitizeNumber(input.yearsToGoal, {
    min: 0,
    max: 60,
    flags,
  });
  const existingAllocatedInr = sanitizeNumber(input.existingAllocatedInr, {
    min: 0,
    flags,
  });
  const priority = sanitizeNumber(input.priority, {
    fallback: 1,
    min: 1,
    max: 99,
    flags,
  });
  const annualStepUpPct = sanitizeNumber(input.annualStepUpPct, {
    fallback: assumptions.defaultStepUpPct,
    min: 0,
    max: 50,
    flags,
  });

  if (yearsToGoal <= 0) {
    flags.push("ZERO_OR_NEGATIVE_HORIZON");
  }

  const monthsToGoal = Math.round(yearsToGoal * 12);
  const defaultInflation = getInflationPctForCategory(
    input.inflationCategory,
    assumptions
  );
  const inflationPctUsed = sanitizeNumber(input.inflationPct, {
    fallback: defaultInflation,
    min: 0,
    max: 25,
    flags,
  });

  const bucket = input.riskBucket ?? inferRiskBucket(yearsToGoal);
  const rawReturnBand =
    input.returnBand ?? assumptions.returnBandsByBucket[bucket];
  const returnBandUsedPct = sanitizeReturnBand(rawReturnBand, flags);

  const inflationAdjustedTargetInr = roundInr(
    inflateTarget(targetTodayInr, inflationPctUsed, yearsToGoal)
  );

  const projectedExistingInr = mapBand(returnBandUsedPct, (r) =>
    roundInr(futureValueLumpSum(existingAllocatedInr, r, monthsToGoal))
  );

  const fundingGapInr = mapBand(projectedExistingInr, (projected) =>
    roundInr(Math.max(0, inflationAdjustedTargetInr - projected))
  );

  if (fundingGapInr.base === 0 && inflationAdjustedTargetInr > 0) {
    flags.push("ALREADY_FUNDED");
  }

  const paused = Boolean(input.paused);

  const requiredMonthlySipInr = paused
    ? { low: 0, base: 0, high: 0 }
    : mapBand(returnBandUsedPct, (r, key) =>
        roundInr(solveRequiredMonthlySip(fundingGapInr[key], r, monthsToGoal))
      );

  const requiredStepUpInitialSipInr = paused
    ? { low: 0, base: 0, high: 0 }
    : mapBand(returnBandUsedPct, (r, key) =>
        roundInr(
          solveRequiredStepUpSip(
            fundingGapInr[key],
            annualStepUpPct,
            r,
            monthsToGoal
          )
        )
      );

  return {
    id: input.id,
    title: input.title,
    priority,
    paused,
    targetTodayInr: roundInr(targetTodayInr),
    yearsToGoal,
    monthsToGoal,
    inflationPctUsed,
    returnBandUsedPct,
    annualStepUpPctUsed: annualStepUpPct,
    existingAllocatedInr: roundInr(existingAllocatedInr),
    inflationAdjustedTargetInr,
    projectedExistingInr,
    fundingGapInr,
    requiredMonthlySipInr,
    requiredStepUpInitialSipInr,
    flags: dedupeFlags(flags),
  };
}
