import { roundInr, sanitizeNumber } from "./assumptions";
import type { FinanceStatusFlag } from "./types";

export interface TaxSectionLimits {
  financialYear: string;
  yearEndDateIso: string;
  section80CLimitInr: number;
  section80CCD1BNpsLimitInr: number;
  section80DSelfNonSeniorLimitInr: number;
  section80DSelfSeniorLimitInr: number;
  section80DParentsNonSeniorLimitInr: number;
  section80DParentsSeniorLimitInr: number;
}

export const CONFIGURABLE_TAX_LIMITS_BY_FY: Record<string, TaxSectionLimits> = {
  "FY 2025-26": {
    financialYear: "FY 2025-26",
    yearEndDateIso: "2026-03-31",
    section80CLimitInr: 150_000,
    section80CCD1BNpsLimitInr: 50_000,
    section80DSelfNonSeniorLimitInr: 25_000,
    section80DSelfSeniorLimitInr: 50_000,
    section80DParentsNonSeniorLimitInr: 25_000,
    section80DParentsSeniorLimitInr: 50_000,
  },
  "FY 2026-27": {
    financialYear: "FY 2026-27",
    yearEndDateIso: "2027-03-31",
    section80CLimitInr: 150_000,
    section80CCD1BNpsLimitInr: 50_000,
    section80DSelfNonSeniorLimitInr: 25_000,
    section80DSelfSeniorLimitInr: 50_000,
    section80DParentsNonSeniorLimitInr: 25_000,
    section80DParentsSeniorLimitInr: 50_000,
  },
};

export interface TaxNudgeInput {
  asOfDateIso: string; // YYYY-MM-DD (pure deterministic input)
  taxRegime?: "OLD" | "NEW";
  claimed80CInr?: number;
  claimedNps80CCD1BInr?: number;
  claimed80DSelfInr?: number;
  claimed80DParentsInr?: number;
  isSeniorCitizen?: boolean;
  parentsAreSenior?: boolean;
  customLimits?: Partial<TaxSectionLimits>;
}

export interface TaxSectionProgress {
  section: "80C" | "80CCD(1B)" | "80D";
  label: string;
  limitInr: number;
  utilizedInr: number;
  remainingInr: number;
  applicableInSelectedRegime: boolean;
}

export interface TaxNudgeItem {
  id: string;
  section: "80C" | "80CCD(1B)" | "80D" | "YEAR_END";
  urgency: "HIGH" | "MEDIUM" | "INFO";
  title: string;
  message: string;
  remainingInr: number;
}

export interface TaxSavingNudgesResult {
  financialYear: string;
  yearEndDateIso: string;
  daysUntilYearEnd: number;
  isYearEndReminderWindow: boolean;
  taxRegime: "OLD" | "NEW";
  limitsUsed: TaxSectionLimits;
  sections: TaxSectionProgress[];
  nudges: TaxNudgeItem[];
  flags: FinanceStatusFlag[];
}

export function resolveIndianFinancialYear(asOfDateIso: string): {
  financialYear: string;
  yearEndDateIso: string;
} {
  const parsed = new Date(`${asOfDateIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return {
      financialYear: "FY 2026-27",
      yearEndDateIso: "2027-03-31",
    };
  }
  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  const fyLabel = `FY ${startYear}-${String(endYear).slice(-2)}`;
  return {
    financialYear: fyLabel,
    yearEndDateIso: `${endYear}-03-31`,
  };
}

function diffDaysUtc(fromIso: string, toIso: string): number {
  const start = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const end = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.ceil((end - start) / (1000 * 60 * 60 * 24)));
}

/**
 * Pure deterministic tax-saving nudges module (80C, NPS 80CCD(1B), 80D) with
 * configurable limits, explicit financial year, and pre-March-31 reminders.
 */
export function evaluateTaxSavingNudges(
  input: TaxNudgeInput
): TaxSavingNudgesResult {
  const flags: FinanceStatusFlag[] = [];
  const fyInfo = resolveIndianFinancialYear(input.asOfDateIso);
  const presetLimits = CONFIGURABLE_TAX_LIMITS_BY_FY[fyInfo.financialYear] ?? {
    ...CONFIGURABLE_TAX_LIMITS_BY_FY["FY 2026-27"]!,
    financialYear: fyInfo.financialYear,
    yearEndDateIso: fyInfo.yearEndDateIso,
  };

  const limitsUsed: TaxSectionLimits = {
    ...presetLimits,
    ...input.customLimits,
    financialYear:
      input.customLimits?.financialYear ?? presetLimits.financialYear,
    yearEndDateIso:
      input.customLimits?.yearEndDateIso ?? presetLimits.yearEndDateIso,
  };

  const taxRegime = input.taxRegime ?? "OLD";
  const isOldRegime = taxRegime === "OLD";

  const utilized80C = sanitizeNumber(input.claimed80CInr, { min: 0, flags });
  const utilizedNps = sanitizeNumber(input.claimedNps80CCD1BInr, {
    min: 0,
    flags,
  });
  const utilized80DSelf = sanitizeNumber(input.claimed80DSelfInr, {
    min: 0,
    flags,
  });
  const utilized80DParents = sanitizeNumber(input.claimed80DParentsInr, {
    min: 0,
    flags,
  });

  const limit80C = sanitizeNumber(limitsUsed.section80CLimitInr, {
    min: 0,
    flags,
  });
  const limitNps = sanitizeNumber(limitsUsed.section80CCD1BNpsLimitInr, {
    min: 0,
    flags,
  });
  const limit80DSelf = input.isSeniorCitizen
    ? limitsUsed.section80DSelfSeniorLimitInr
    : limitsUsed.section80DSelfNonSeniorLimitInr;
  const limit80DParents = input.parentsAreSenior
    ? limitsUsed.section80DParentsSeniorLimitInr
    : limitsUsed.section80DParentsNonSeniorLimitInr;
  const limit80DTotal = roundInr(limit80DSelf + limit80DParents);
  const utilized80DTotal = roundInr(utilized80DSelf + utilized80DParents);

  const rem80C = roundInr(Math.max(0, limit80C - utilized80C));
  const remNps = roundInr(Math.max(0, limitNps - utilizedNps));
  const rem80D = roundInr(Math.max(0, limit80DTotal - utilized80DTotal));

  const sections: TaxSectionProgress[] = [
    {
      section: "80C",
      label: "Section 80C (EPF / PPF / Term / Tuition / Tax-Saver)",
      limitInr: limit80C,
      utilizedInr: roundInr(utilized80C),
      remainingInr: rem80C,
      applicableInSelectedRegime: isOldRegime,
    },
    {
      section: "80CCD(1B)",
      label: "Section 80CCD(1B) (Additional NPS Contribution)",
      limitInr: limitNps,
      utilizedInr: roundInr(utilizedNps),
      remainingInr: remNps,
      applicableInSelectedRegime: isOldRegime,
    },
    {
      section: "80D",
      label: "Section 80D (Health Insurance Premiums)",
      limitInr: limit80DTotal,
      utilizedInr: utilized80DTotal,
      remainingInr: rem80D,
      applicableInSelectedRegime: isOldRegime,
    },
  ];

  const daysUntilYearEnd = diffDaysUtc(
    input.asOfDateIso,
    limitsUsed.yearEndDateIso
  );
  const isYearEndReminderWindow = daysUntilYearEnd <= 135; // Mid-Nov through Mar 31
  const urgency: "HIGH" | "MEDIUM" | "INFO" =
    daysUntilYearEnd <= 45
      ? "HIGH"
      : isYearEndReminderWindow
        ? "MEDIUM"
        : "INFO";

  const nudges: TaxNudgeItem[] = [];

  if (isYearEndReminderWindow) {
    nudges.push({
      id: `year-end-${limitsUsed.financialYear}`,
      section: "YEAR_END",
      urgency,
      title: `${limitsUsed.financialYear} Year-End Tax Reminder (${daysUntilYearEnd} days left)`,
      message: `${limitsUsed.financialYear} ends on ${limitsUsed.yearEndDateIso}. Review eligible deductions before March 31 so you don't rush at the last minute.`,
      remainingInr: isOldRegime ? rem80C + remNps + rem80D : 0,
    });
  }

  if (isOldRegime) {
    if (rem80C > 0) {
      nudges.push({
        id: "nudge-80c",
        section: "80C",
        urgency,
        title: `Section 80C Room: ₹${rem80C.toLocaleString("en-IN")}`,
        message: `You have utilized ₹${roundInr(utilized80C).toLocaleString("en-IN")} of your ₹${limit80C.toLocaleString("en-IN")} 80C limit for ${limitsUsed.financialYear}.`,
        remainingInr: rem80C,
      });
    }
    if (remNps > 0) {
      nudges.push({
        id: "nudge-80ccd1b",
        section: "80CCD(1B)",
        urgency,
        title: `NPS 80CCD(1B) Room: ₹${remNps.toLocaleString("en-IN")}`,
        message: `Additional ₹${remNps.toLocaleString("en-IN")} deduction room remains under NPS 80CCD(1B) (limit ₹${limitNps.toLocaleString("en-IN")}) for ${limitsUsed.financialYear}.`,
        remainingInr: remNps,
      });
    }
    if (rem80D > 0) {
      nudges.push({
        id: "nudge-80d",
        section: "80D",
        urgency,
        title: `Section 80D Health Cover Room: ₹${rem80D.toLocaleString("en-IN")}`,
        message: `You have ₹${rem80D.toLocaleString("en-IN")} remaining under Section 80D (limit ₹${limit80DTotal.toLocaleString("en-IN")}) for ${limitsUsed.financialYear}.`,
        remainingInr: rem80D,
      });
    }
  } else {
    nudges.push({
      id: "nudge-new-regime-note",
      section: "80C",
      urgency: "INFO",
      title: `New Tax Regime Selected (${limitsUsed.financialYear})`,
      message:
        "Under the New Regime, standard 80C/80D/80CCD(1B) deductions do not apply—keep health insurance active for protection and review employer NPS (80CCD(2)) if offered.",
      remainingInr: 0,
    });
  }

  return {
    financialYear: limitsUsed.financialYear,
    yearEndDateIso: limitsUsed.yearEndDateIso,
    daysUntilYearEnd,
    isYearEndReminderWindow,
    taxRegime,
    limitsUsed,
    sections,
    nudges,
    flags,
  };
}
