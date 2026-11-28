import {
  DEFAULT_ASSUMPTIONS,
  dedupeFlags,
  roundInr,
  sanitizeNumber,
  sanitizeReturnBand,
} from "./assumptions";
import {
  futureValueLumpSum,
  inflateTarget,
  mapBand,
  solveRequiredMonthlySip,
  solveRequiredStepUpSip,
} from "./goals";
import type {
  FinanceAssumptions,
  FinanceStatusFlag,
  RetirementCalculationResult,
  RetirementInput,
} from "./types";

/**
 * Computes present value at retirement of monthly expenses growing at
 * `postRetirementInflationPct` over `retirementYears`, discounted at
 * `postRetirementReturnPct`. Uses an exact month-by-month discount sum or
 * closed-form real rate, guaranteeing zero singularities when return === inflation.
 */
export function calculateAnnuityCorpusRequired(
  initialMonthlyExpenseInr: number,
  postRetirementReturnPct: number,
  postRetirementInflationPct: number,
  retirementYears: number
): number {
  if (initialMonthlyExpenseInr <= 0 || retirementYears <= 0) return 0;

  const months = Math.round(retirementYears * 12);
  const monthlyReturn = postRetirementReturnPct / 100 / 12;
  const monthlyInflation = postRetirementInflationPct / 100 / 12;

  // Real monthly rate: (1 + r_m) / (1 + i_m) - 1
  const realMonthlyRate = (1 + monthlyReturn) / (1 + monthlyInflation) - 1;

  if (Math.abs(realMonthlyRate) < 1e-9) {
    return initialMonthlyExpenseInr * months;
  }

  // Present value of beginning-of-month inflation-indexed withdrawals
  return (
    initialMonthlyExpenseInr *
    (1 + realMonthlyRate) *
    ((1 - (1 + realMonthlyRate) ** -months) / realMonthlyRate)
  );
}

/**
 * Deterministic retirement corpus and monthly SIP calculator across low/base/high bands.
 */
export function calculateRetirementCorpus(
  input: RetirementInput,
  assumptions: FinanceAssumptions = DEFAULT_ASSUMPTIONS
): RetirementCalculationResult {
  const flags: FinanceStatusFlag[] = [];

  const currentAge = sanitizeNumber(input.currentAge, {
    min: 18,
    max: 95,
    flags,
  });
  const retirementAge = sanitizeNumber(input.retirementAge, {
    fallback: assumptions.retirementDefaults.retirementAge,
    min: 25,
    max: 95,
    flags,
  });
  const lifeExpectancyAge = sanitizeNumber(input.lifeExpectancyAge, {
    fallback: assumptions.retirementDefaults.lifeExpectancyAge,
    min: Math.max(retirementAge + 1, 60),
    max: 110,
    flags,
  });

  const monthlyExpensesTodayInr = sanitizeNumber(
    input.monthlyExpensesTodayInr,
    { min: 0, flags }
  );
  const replacementRatioPct = sanitizeNumber(input.expenseReplacementRatioPct, {
    fallback: assumptions.retirementDefaults.expenseReplacementRatioPct,
    min: 10,
    max: 200,
    flags,
  });
  const preRetirementInflationPct = sanitizeNumber(
    input.preRetirementInflationPct,
    { fallback: assumptions.generalInflationPct, min: 0, max: 25, flags }
  );
  const postRetirementInflationPct = sanitizeNumber(
    input.postRetirementInflationPct,
    {
      fallback: assumptions.retirementDefaults.postRetirementInflationPct,
      min: 0,
      max: 25,
      flags,
    }
  );

  const preRetirementReturnBand = sanitizeReturnBand(
    input.preRetirementReturnBand ?? assumptions.returnBandsByBucket.LONG_TERM,
    flags
  );
  const postRetirementReturnBand = sanitizeReturnBand(
    input.postRetirementReturnBand ??
      assumptions.retirementDefaults.postRetirementReturnBand,
    flags
  );

  const existingRetirementCorpusInr = sanitizeNumber(
    input.existingRetirementCorpusInr,
    { min: 0, flags }
  );
  const annualStepUpPct = sanitizeNumber(input.annualStepUpPct, {
    fallback: assumptions.defaultStepUpPct,
    min: 0,
    max: 50,
    flags,
  });

  const yearsToRetirement = Math.max(0, retirementAge - currentAge);
  const retirementDurationYears = Math.max(
    1,
    lifeExpectancyAge - Math.max(currentAge, retirementAge)
  );

  if (yearsToRetirement <= 0) {
    flags.push("ALREADY_RETIRED_OR_AT_RETIREMENT");
  }

  const baseMonthlyToday =
    monthlyExpensesTodayInr * (replacementRatioPct / 100);
  const monthlyExpenseAtRetirementInr = roundInr(
    inflateTarget(
      baseMonthlyToday,
      preRetirementInflationPct,
      yearsToRetirement
    )
  );

  const requiredCorpusInr = mapBand(postRetirementReturnBand, (r) =>
    roundInr(
      calculateAnnuityCorpusRequired(
        monthlyExpenseAtRetirementInr,
        r,
        postRetirementInflationPct,
        retirementDurationYears
      )
    )
  );

  const monthsToRetirement = Math.round(yearsToRetirement * 12);
  const projectedExistingCorpusInr = mapBand(preRetirementReturnBand, (r) =>
    roundInr(
      futureValueLumpSum(existingRetirementCorpusInr, r, monthsToRetirement)
    )
  );

  const corpusGapInr = mapBand(requiredCorpusInr, (reqCorpus, key) =>
    roundInr(Math.max(0, reqCorpus - projectedExistingCorpusInr[key]))
  );

  if (corpusGapInr.base === 0 && requiredCorpusInr.base > 0) {
    flags.push("ALREADY_FUNDED");
  }

  const requiredMonthlySipInr = mapBand(preRetirementReturnBand, (r, key) =>
    roundInr(solveRequiredMonthlySip(corpusGapInr[key], r, monthsToRetirement))
  );

  const requiredStepUpInitialSipInr = mapBand(
    preRetirementReturnBand,
    (r, key) =>
      roundInr(
        solveRequiredStepUpSip(
          corpusGapInr[key],
          annualStepUpPct,
          r,
          monthsToRetirement
        )
      )
  );

  return {
    currentAge,
    retirementAge,
    lifeExpectancyAge,
    yearsToRetirement,
    retirementDurationYears,
    monthlyExpenseAtRetirementInr,
    preRetirementInflationPctUsed: preRetirementInflationPct,
    postRetirementInflationPctUsed: postRetirementInflationPct,
    preRetirementReturnBandUsedPct: preRetirementReturnBand,
    postRetirementReturnBandUsedPct: postRetirementReturnBand,
    annualStepUpPctUsed: annualStepUpPct,
    existingRetirementCorpusInr: roundInr(existingRetirementCorpusInr),
    requiredCorpusInr,
    projectedExistingCorpusInr,
    corpusGapInr,
    requiredMonthlySipInr,
    requiredStepUpInitialSipInr,
    flags: dedupeFlags(flags),
  };
}
