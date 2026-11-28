import {
  DEFAULT_ASSUMPTIONS,
  dedupeFlags,
  roundInr,
  roundPct,
  sanitizeNumber,
} from "./assumptions";
import type {
  CashFlowInput,
  CashFlowMetrics,
  FinanceStatusFlag,
} from "./types";

/**
 * Computes monthly surplus, savings rate, debt-to-income ratio, and
 * 6-month emergency fund target and gap. Never throws on invalid inputs.
 */
export function calculateCashFlowMetrics(
  input: CashFlowInput
): CashFlowMetrics {
  const flags: FinanceStatusFlag[] = [];

  const monthlyIncomeInr = sanitizeNumber(input.monthlyIncomeInr, {
    min: 0,
    flags,
  });
  const monthlyExpensesInr = sanitizeNumber(input.monthlyExpensesInr, {
    min: 0,
    flags,
  });
  const monthlyEmiInr = sanitizeNumber(input.monthlyEmiInr, { min: 0, flags });
  const liquidAssetsInr = sanitizeNumber(input.liquidAssetsInr, {
    min: 0,
    flags,
  });

  const emergencyMonths = sanitizeNumber(input.emergencyFundMonths, {
    fallback: DEFAULT_ASSUMPTIONS.emergencyFundMonths,
    min: 1,
    max: 24,
    flags,
  });
  const dtiThresholdPct = sanitizeNumber(input.highDebtToIncomeThresholdPct, {
    fallback: DEFAULT_ASSUMPTIONS.highDebtToIncomeThresholdPct,
    min: 1,
    max: 100,
    flags,
  });

  const monthlySurplusInr = roundInr(
    monthlyIncomeInr - monthlyExpensesInr - monthlyEmiInr
  );

  let savingsRatePct = 0;
  let debtToIncomePct = 0;

  if (monthlyIncomeInr <= 0) {
    flags.push("NEGATIVE_OR_ZERO_INCOME");
    if (monthlyEmiInr > 0) {
      debtToIncomePct = 100;
      flags.push("HIGH_DEBT_LOAD");
    }
  } else {
    savingsRatePct = roundPct((monthlySurplusInr / monthlyIncomeInr) * 100);
    debtToIncomePct = roundPct((monthlyEmiInr / monthlyIncomeInr) * 100);
    if (debtToIncomePct > dtiThresholdPct) {
      flags.push("HIGH_DEBT_LOAD");
    }
  }

  if (monthlySurplusInr < 0) {
    flags.push("NEGATIVE_SURPLUS");
  }

  const emergencyFundTargetInr = roundInr(monthlyExpensesInr * emergencyMonths);
  const emergencyFundGapInr = roundInr(
    Math.max(0, emergencyFundTargetInr - liquidAssetsInr)
  );
  const emergencyMonthsCovered =
    monthlyExpensesInr > 0
      ? roundPct(liquidAssetsInr / monthlyExpensesInr, 1)
      : emergencyMonths;

  if (emergencyFundGapInr > 0) {
    flags.push("EMERGENCY_FUND_GAP");
  }

  return {
    monthlyIncomeInr: roundInr(monthlyIncomeInr),
    monthlyExpensesInr: roundInr(monthlyExpensesInr),
    monthlyEmiInr: roundInr(monthlyEmiInr),
    monthlySurplusInr,
    savingsRatePct,
    debtToIncomePct,
    liquidAssetsInr: roundInr(liquidAssetsInr),
    emergencyFundTargetInr,
    emergencyFundGapInr,
    emergencyMonthsCovered,
    flags: dedupeFlags(flags),
  };
}
