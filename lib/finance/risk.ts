import {
  DEFAULT_ASSUMPTIONS,
  dedupeFlags,
  roundInr,
  sanitizeNumber,
} from "./assumptions";
import type {
  AssetAllocationRange,
  FinanceStatusFlag,
  RiskAssessmentResult,
  RiskProfileLevel,
  RiskQuestionnaireInput,
  ScenarioBand,
} from "./types";

const ALLOCATION_BY_PROFILE: Record<RiskProfileLevel, AssetAllocationRange> = {
  CONSERVATIVE: {
    equityPct: { min: 10, target: 25, max: 35 },
    debtPct: { min: 50, target: 60, max: 75 },
    goldAndCashPct: { min: 10, target: 15, max: 25 },
  },
  MODERATE: {
    equityPct: { min: 40, target: 55, max: 65 },
    debtPct: { min: 25, target: 35, max: 45 },
    goldAndCashPct: { min: 5, target: 10, max: 15 },
  },
  AGGRESSIVE: {
    equityPct: { min: 65, target: 75, max: 85 },
    debtPct: { min: 10, target: 18, max: 25 },
    goldAndCashPct: { min: 5, target: 7, max: 10 },
  },
};

const RETURN_BAND_BY_PROFILE: Record<RiskProfileLevel, ScenarioBand<number>> = {
  CONSERVATIVE: DEFAULT_ASSUMPTIONS.returnBandsByBucket.SHORT_TERM,
  MODERATE: DEFAULT_ASSUMPTIONS.returnBandsByBucket.MEDIUM_TERM,
  AGGRESSIVE: DEFAULT_ASSUMPTIONS.returnBandsByBucket.LONG_TERM,
};

function scoreHorizon(years: number): number {
  if (years < 3) return 1;
  if (years < 5) return 2;
  if (years < 8) return 3;
  if (years < 12) return 4;
  return 5;
}

/**
 * Deterministically scores a 6-dimension risk questionnaire into
 * CONSERVATIVE, MODERATE, or AGGRESSIVE with an educational allocation range.
 */
export function scoreRiskProfile(
  input: RiskQuestionnaireInput = {}
): RiskAssessmentResult {
  const flags: FinanceStatusFlag[] = [];

  const hasMissing =
    input.horizonYears === undefined ||
    input.incomeStabilityScore === undefined ||
    input.drawdownComfortScore === undefined ||
    input.investingExperienceScore === undefined ||
    input.emergencyReadinessScore === undefined ||
    input.timelineFlexibilityScore === undefined;

  if (hasMissing) {
    flags.push("INCOMPLETE_RISK_ANSWERS_DEFAULTED");
  }

  const horizonYears = sanitizeNumber(input.horizonYears, {
    fallback: 5,
    min: 0,
    max: 60,
    flags,
  });
  const horizonPts = scoreHorizon(horizonYears);

  const stabilityPts = sanitizeNumber(input.incomeStabilityScore, {
    fallback: 3,
    min: 1,
    max: 5,
    flags,
  });
  const drawdownPts = sanitizeNumber(input.drawdownComfortScore, {
    fallback: 3,
    min: 1,
    max: 5,
    flags,
  });
  const experiencePts = sanitizeNumber(input.investingExperienceScore, {
    fallback: 3,
    min: 1,
    max: 5,
    flags,
  });
  const emergencyPts = sanitizeNumber(input.emergencyReadinessScore, {
    fallback: 3,
    min: 1,
    max: 5,
    flags,
  });
  const flexibilityPts = sanitizeNumber(input.timelineFlexibilityScore, {
    fallback: 3,
    min: 1,
    max: 5,
    flags,
  });

  // Total raw points between 6 and 30 -> normalized to 0..100
  const rawSum =
    horizonPts +
    stabilityPts +
    drawdownPts +
    experiencePts +
    emergencyPts +
    flexibilityPts;
  const normalizedScore = roundInr(((rawSum - 6) / 24) * 100);

  let profile: RiskProfileLevel;
  if (normalizedScore < 38) {
    profile = "CONSERVATIVE";
  } else if (normalizedScore < 70) {
    profile = "MODERATE";
  } else {
    profile = "AGGRESSIVE";
  }

  // Guardrail: short horizons (< 3 years) should never be placed in aggressive equity risk
  if (horizonYears < 3 && profile !== "CONSERVATIVE") {
    profile = "CONSERVATIVE";
    flags.push("SHORT_HORIZON_CONSERVATIVE_CAP");
  }

  return {
    score: normalizedScore,
    profile,
    allocationRange: ALLOCATION_BY_PROFILE[profile],
    suggestedReturnBandPct: { ...RETURN_BAND_BY_PROFILE[profile] },
    flags: dedupeFlags(flags),
  };
}
