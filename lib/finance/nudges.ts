import { roundInr } from "./assumptions";
import type { GeneratedPlan } from "./types";

export type ProactiveNudgeType =
  | "CHECKIN_DUE"
  | "EMERGENCY_GAP"
  | "HIGH_INTEREST_DEBT"
  | "INSURANCE_GAP"
  | "SAVING_SHORTFALL"
  | "HABIT_STREAK";

export interface ProactiveNudge {
  id: string;
  type: ProactiveNudgeType;
  severity: "INFO" | "ATTENTION" | "CELEBRATE";
  title: string;
  message: string;
  suggestedPrompt: string;
}

/**
 * Generates proactive nudges strictly from deterministic plan & check-in checks.
 * Never invents numbers or rewards risk-taking.
 */
export function evaluateProactiveNudges(params: {
  plan: GeneratedPlan;
  currentMonthKey: string;
  lastCheckInMonthKey?: string | null;
  actualMonthlySavingInr?: number;
  checkInStreakCount?: number;
}): ProactiveNudge[] {
  const {
    plan,
    currentMonthKey,
    lastCheckInMonthKey,
    actualMonthlySavingInr,
    checkInStreakCount = 0,
  } = params;
  const nudges: ProactiveNudge[] = [];

  if (lastCheckInMonthKey !== currentMonthKey) {
    nudges.push({
      id: `nudge-checkin-${currentMonthKey}`,
      type: "CHECKIN_DUE",
      severity: "INFO",
      title: "Monthly Check-In Ready",
      message: `Your ${currentMonthKey} check-in takes 2 minutes and keeps your health score up to date.`,
      suggestedPrompt: "Start my monthly check-in",
    });
  }

  if (plan.cashFlow.emergencyFundGapInr > 0) {
    nudges.push({
      id: "nudge-emergency-gap",
      type: "EMERGENCY_GAP",
      severity: "ATTENTION",
      title: "Emergency Cushion Gap",
      message: `You are ₹${roundInr(plan.cashFlow.emergencyFundGapInr).toLocaleString("en-IN")} away from your 6-month emergency target.`,
      suggestedPrompt: "How can I close my emergency fund gap?",
    });
  }

  const highInterestDebts = (plan.inputSnapshot.debts ?? []).filter(
    (d) =>
      d.outstandingInr > 0 &&
      d.annualInterestPct >= plan.assumptions.highInterestDebtThresholdPct
  );
  if (highInterestDebts.length > 0) {
    nudges.push({
      id: "nudge-high-interest-debt",
      type: "HIGH_INTEREST_DEBT",
      severity: "ATTENTION",
      title: "High-Interest Debt Active",
      message: `${highInterestDebts.length} debt(s) above ${plan.assumptions.highInterestDebtThresholdPct}% APR are prioritized before long-term goals.`,
      suggestedPrompt: "Explain why my high-interest debt comes first",
    });
  }

  if (plan.insuranceGaps.hasGap) {
    nudges.push({
      id: "nudge-insurance-gap",
      type: "INSURANCE_GAP",
      severity: "ATTENTION",
      title: "Protection Cover Check",
      message:
        "A term life or health cover gap was flagged—closing it keeps your goal SIPs safe from surprises.",
      suggestedPrompt:
        "What are my insurance gaps and how do they affect my score?",
    });
  }

  if (
    actualMonthlySavingInr !== undefined &&
    actualMonthlySavingInr < plan.totalRequiredBaseSipInr
  ) {
    const gap = roundInr(plan.totalRequiredBaseSipInr - actualMonthlySavingInr);
    nudges.push({
      id: "nudge-saving-shortfall",
      type: "SAVING_SHORTFALL",
      severity: "ATTENTION",
      title: "Monthly Saving Below Plan",
      message: `Current saving is ₹${gap.toLocaleString("en-IN")}/mo below your base plan requirement.`,
      suggestedPrompt: "What happens if I save less this month?",
    });
  }

  if (checkInStreakCount >= 2) {
    nudges.push({
      id: "nudge-habit-streak",
      type: "HABIT_STREAK",
      severity: "CELEBRATE",
      title: `${checkInStreakCount}-Month Check-In Streak!`,
      message:
        "Consistent monthly check-ins build calm money habits over time.",
      suggestedPrompt: "Show my plan health score breakdown",
    });
  }

  return nudges;
}
