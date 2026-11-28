import { roundInr } from "./assumptions";
import { evaluateTaxSavingNudges } from "./tax-nudges";
import type { GeneratedPlan } from "./types";

export type ScheduledJobType =
  "MONTHLY_REVIEW" | "CHECKIN_REMINDER" | "OFF_TRACK_ALERT" | "TAX_DEADLINE";

export interface NotificationPreferenceFlags {
  notifyMonthlyReview: boolean;
  notifyCheckInReminder: boolean;
  notifyOffTrackAlert: boolean;
  notifyTaxDeadline: boolean;
}

export interface ScheduledNotificationSpec {
  id: string;
  type: ScheduledJobType;
  titleKey: string;
  severity: "INFO" | "ATTENTION";
  facts: Record<string, string | number | boolean>;
  defaultHeadline: string;
  defaultMessage: string;
}

/**
 * Pure deterministic scheduler trigger checks for monthly reviews, check-in
 * reminders, off-track alerts, and FY tax deadlines. Zero LLM math.
 */
export function evaluateScheduledNotifications(params: {
  plan: GeneratedPlan;
  today?: Date;
  lastCheckInMonthKey?: string | null;
  actualMonthlySavingInr?: number;
  preferences?: Partial<NotificationPreferenceFlags>;
  taxClaimed80CInr?: number;
  taxClaimedNpsInr?: number;
  taxClaimed80DInr?: number;
}): ScheduledNotificationSpec[] {
  const {
    plan,
    today = new Date(),
    lastCheckInMonthKey,
    actualMonthlySavingInr,
    preferences,
    taxClaimed80CInr = 0,
    taxClaimedNpsInr = 0,
    taxClaimed80DInr = 0,
  } = params;

  const prefs: NotificationPreferenceFlags = {
    notifyMonthlyReview: preferences?.notifyMonthlyReview ?? true,
    notifyCheckInReminder: preferences?.notifyCheckInReminder ?? true,
    notifyOffTrackAlert: preferences?.notifyOffTrackAlert ?? true,
    notifyTaxDeadline: preferences?.notifyTaxDeadline ?? true,
  };

  const monthKey = today.toISOString().slice(0, 7);
  const out: ScheduledNotificationSpec[] = [];

  if (prefs.notifyMonthlyReview) {
    out.push({
      id: `job-monthly-review-${monthKey}`,
      type: "MONTHLY_REVIEW",
      titleKey: "notifications.monthlyReview",
      severity: "INFO",
      facts: {
        monthKey,
        healthScore: plan.healthScore.totalScore,
        requiredBaseSipInr: roundInr(plan.totalRequiredBaseSipInr),
        monthlySurplusInr: roundInr(plan.cashFlow.monthlySurplusInr),
      },
      defaultHeadline: `Monthly Plan Review (${monthKey})`,
      defaultMessage: `Your Plan Health Score is ${plan.healthScore.totalScore}/100 with a Base monthly SIP target of ₹${roundInr(plan.totalRequiredBaseSipInr).toLocaleString("en-IN")}.`,
    });
  }

  if (prefs.notifyCheckInReminder && lastCheckInMonthKey !== monthKey) {
    out.push({
      id: `job-checkin-${monthKey}`,
      type: "CHECKIN_REMINDER",
      titleKey: "notifications.checkInReminder",
      severity: "INFO",
      facts: {
        monthKey,
        lastCheckInMonthKey: lastCheckInMonthKey ?? "none",
      },
      defaultHeadline: `2-Minute Check-In Due (${monthKey})`,
      defaultMessage: `Complete your quick ${monthKey} money check-in to keep your habit streak and Health Score current.`,
    });
  }

  const savingShortfall =
    actualMonthlySavingInr !== undefined
      ? Math.max(
          0,
          roundInr(plan.totalRequiredBaseSipInr - actualMonthlySavingInr)
        )
      : 0;
  const isOffTrack =
    savingShortfall > 0 ||
    plan.cashFlow.monthlySurplusInr < plan.totalRequiredBaseSipInr;

  if (prefs.notifyOffTrackAlert && isOffTrack) {
    const gap =
      savingShortfall > 0
        ? savingShortfall
        : roundInr(
            Math.max(
              0,
              plan.totalRequiredBaseSipInr - plan.cashFlow.monthlySurplusInr
            )
          );
    out.push({
      id: `job-offtrack-${monthKey}`,
      type: "OFF_TRACK_ALERT",
      titleKey: "notifications.offTrackAlert",
      severity: "ATTENTION",
      facts: {
        monthKey,
        shortfallInr: gap,
        requiredBaseSipInr: roundInr(plan.totalRequiredBaseSipInr),
      },
      defaultHeadline: "Plan Off-Track Alert",
      defaultMessage: `Monthly saving is currently ₹${gap.toLocaleString("en-IN")} below your Base goal SIP target. Review goals or trade-offs calmly.`,
    });
  }

  if (prefs.notifyTaxDeadline) {
    const taxReport = evaluateTaxSavingNudges({
      asOfDateIso: today.toISOString().slice(0, 10),
      taxRegime: "OLD",
      claimed80CInr: taxClaimed80CInr,
      claimedNps80CCD1BInr: taxClaimedNpsInr,
      claimed80DSelfInr: taxClaimed80DInr,
    });
    const remaining80CInr =
      taxReport.sections.find((s) => s.section === "80C")?.remainingInr ?? 0;
    const remainingNpsInr =
      taxReport.sections.find((s) => s.section === "80CCD(1B)")?.remainingInr ??
      0;
    const remaining80DInr =
      taxReport.sections.find((s) => s.section === "80D")?.remainingInr ?? 0;
    const totalRemainingTax =
      remaining80CInr + remainingNpsInr + remaining80DInr;

    if (taxReport.daysUntilYearEnd <= 150 && totalRemainingTax > 0) {
      out.push({
        id: `job-tax-${taxReport.financialYear}-${monthKey}`,
        type: "TAX_DEADLINE",
        titleKey: "notifications.taxDeadline",
        severity: taxReport.isYearEndReminderWindow ? "ATTENTION" : "INFO",
        facts: {
          financialYear: taxReport.financialYear,
          daysUntilYearEnd: taxReport.daysUntilYearEnd,
          remaining80CInr,
          remainingNpsInr,
          remaining80DInr,
        },
        defaultHeadline: `Tax-Saving Reminder (${taxReport.financialYear})`,
        defaultMessage: `${taxReport.daysUntilYearEnd} days left before March 31: remaining Old-Regime reference headroom is ₹${remaining80CInr.toLocaleString("en-IN")} under 80C and ₹${remainingNpsInr.toLocaleString("en-IN")} under NPS 80CCD(1B).`,
      });
    }
  }

  return out;
}
