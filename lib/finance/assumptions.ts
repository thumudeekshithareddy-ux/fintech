import type {
  FinanceAssumptionOverrides,
  FinanceAssumptions,
  FinanceStatusFlag,
  InflationCategory,
  RiskBucket,
  ScenarioBand,
} from "./types";

export const FINANCE_ENGINE_VERSION = "1.0.0" as const;

export const DEFAULT_ASSUMPTIONS: FinanceAssumptions = {
  engineVersion: FINANCE_ENGINE_VERSION,
  generalInflationPct: 6,
  educationInflationPct: 8,
  medicalInflationPct: 10,
  emergencyFundMonths: 6,
  highInterestDebtThresholdPct: 11,
  highDebtToIncomeThresholdPct: 40,
  defaultStepUpPct: 0,
  sipCompoundingMode: "ORDINARY_END_OF_MONTH",
  returnBandsByBucket: {
    SHORT_TERM: { low: 5, base: 6, high: 7 },
    MEDIUM_TERM: { low: 7, base: 9, high: 11 },
    LONG_TERM: { low: 9, base: 12, high: 14 },
  },
  retirementDefaults: {
    retirementAge: 60,
    lifeExpectancyAge: 85,
    expenseReplacementRatioPct: 75,
    postRetirementInflationPct: 6,
    postRetirementReturnBand: { low: 6, base: 7, high: 8 },
  },
  insuranceGuidelines: {
    lifeCoverIncomeMultiple: 10,
    healthCoverPerAdultInr: 500_000,
    healthCoverPerDependentInr: 250_000,
  },
  taxReferenceLimits: {
    financialYear: "FY 2025-26",
    section80CMaxInr: 150_000,
    section80CCD1BMaxInr: 50_000,
    section80DSelfMaxInr: 25_000,
    section80DParentsMaxInr: 25_000,
    newRegimeStandardDeductionSalariedInr: 75_000,
    oldRegimeStandardDeductionSalariedInr: 50_000,
    ltcgEquityExemptionInr: 125_000,
  },
};

export function roundInr(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

export function roundPct(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Clamps numeric inputs into finite bounds and records a flag instead of throwing.
 */
export function sanitizeNumber(
  value: number | undefined,
  options: {
    fallback?: number;
    min?: number;
    max?: number;
    flags?: FinanceStatusFlag[];
  } = {}
): number {
  const fallback = options.fallback ?? 0;
  const min = options.min ?? 0;
  const max = options.max ?? Number.MAX_SAFE_INTEGER;

  if (value === undefined) return fallback;
  if (!Number.isFinite(value)) {
    options.flags?.push("INVALID_INPUT_CLAMPED");
    return fallback;
  }
  if (value < min) {
    options.flags?.push("INVALID_INPUT_CLAMPED");
    return min;
  }
  if (value > max) {
    options.flags?.push("INVALID_INPUT_CLAMPED");
    return max;
  }
  return value;
}

export function sanitizeReturnBand(
  band: ScenarioBand<number>,
  flags?: FinanceStatusFlag[]
): ScenarioBand<number> {
  const low = sanitizeNumber(band.low, { min: 0, max: 30, flags });
  const base = sanitizeNumber(band.base, { min: low, max: 30, flags });
  const high = sanitizeNumber(band.high, { min: base, max: 35, flags });
  return { low, base, high };
}

export function resolveAssumptions(
  overrides?: FinanceAssumptionOverrides,
  flags?: FinanceStatusFlag[]
): FinanceAssumptions {
  if (!overrides) {
    return {
      ...DEFAULT_ASSUMPTIONS,
      returnBandsByBucket: {
        SHORT_TERM: { ...DEFAULT_ASSUMPTIONS.returnBandsByBucket.SHORT_TERM },
        MEDIUM_TERM: { ...DEFAULT_ASSUMPTIONS.returnBandsByBucket.MEDIUM_TERM },
        LONG_TERM: { ...DEFAULT_ASSUMPTIONS.returnBandsByBucket.LONG_TERM },
      },
      retirementDefaults: {
        ...DEFAULT_ASSUMPTIONS.retirementDefaults,
        postRetirementReturnBand: {
          ...DEFAULT_ASSUMPTIONS.retirementDefaults.postRetirementReturnBand,
        },
      },
      insuranceGuidelines: { ...DEFAULT_ASSUMPTIONS.insuranceGuidelines },
      taxReferenceLimits: { ...DEFAULT_ASSUMPTIONS.taxReferenceLimits },
    };
  }

  return {
    ...DEFAULT_ASSUMPTIONS,
    generalInflationPct: sanitizeNumber(overrides.generalInflationPct, {
      fallback: DEFAULT_ASSUMPTIONS.generalInflationPct,
      min: 0,
      max: 25,
      flags,
    }),
    educationInflationPct: sanitizeNumber(overrides.educationInflationPct, {
      fallback: DEFAULT_ASSUMPTIONS.educationInflationPct,
      min: 0,
      max: 25,
      flags,
    }),
    medicalInflationPct: sanitizeNumber(overrides.medicalInflationPct, {
      fallback: DEFAULT_ASSUMPTIONS.medicalInflationPct,
      min: 0,
      max: 25,
      flags,
    }),
    emergencyFundMonths: sanitizeNumber(overrides.emergencyFundMonths, {
      fallback: DEFAULT_ASSUMPTIONS.emergencyFundMonths,
      min: 1,
      max: 24,
      flags,
    }),
    highInterestDebtThresholdPct: sanitizeNumber(
      overrides.highInterestDebtThresholdPct,
      {
        fallback: DEFAULT_ASSUMPTIONS.highInterestDebtThresholdPct,
        min: 0,
        max: 50,
        flags,
      }
    ),
    defaultStepUpPct: sanitizeNumber(overrides.defaultStepUpPct, {
      fallback: DEFAULT_ASSUMPTIONS.defaultStepUpPct,
      min: 0,
      max: 50,
      flags,
    }),
    returnBandsByBucket: {
      SHORT_TERM: sanitizeReturnBand(
        overrides.returnBandsByBucket?.SHORT_TERM ??
          DEFAULT_ASSUMPTIONS.returnBandsByBucket.SHORT_TERM,
        flags
      ),
      MEDIUM_TERM: sanitizeReturnBand(
        overrides.returnBandsByBucket?.MEDIUM_TERM ??
          DEFAULT_ASSUMPTIONS.returnBandsByBucket.MEDIUM_TERM,
        flags
      ),
      LONG_TERM: sanitizeReturnBand(
        overrides.returnBandsByBucket?.LONG_TERM ??
          DEFAULT_ASSUMPTIONS.returnBandsByBucket.LONG_TERM,
        flags
      ),
    },
    retirementDefaults: {
      ...DEFAULT_ASSUMPTIONS.retirementDefaults,
      postRetirementReturnBand: {
        ...DEFAULT_ASSUMPTIONS.retirementDefaults.postRetirementReturnBand,
      },
    },
    insuranceGuidelines: { ...DEFAULT_ASSUMPTIONS.insuranceGuidelines },
    taxReferenceLimits: { ...DEFAULT_ASSUMPTIONS.taxReferenceLimits },
  };
}

export function inferRiskBucket(yearsToGoal: number): RiskBucket {
  if (yearsToGoal < 3) return "SHORT_TERM";
  if (yearsToGoal <= 7) return "MEDIUM_TERM";
  return "LONG_TERM";
}

export function getInflationPctForCategory(
  category: InflationCategory | undefined,
  assumptions: FinanceAssumptions
): number {
  switch (category) {
    case "EDUCATION":
      return assumptions.educationInflationPct;
    case "MEDICAL":
      return assumptions.medicalInflationPct;
    default:
      return assumptions.generalInflationPct;
  }
}

export function dedupeFlags(flags: FinanceStatusFlag[]): FinanceStatusFlag[] {
  return Array.from(new Set(flags));
}
