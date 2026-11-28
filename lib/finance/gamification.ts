import { roundInr } from "./assumptions";
import type { GeneratedPlan } from "./types";

export const EMERGENCY_MILESTONE_THRESHOLDS = [25, 50, 75, 100] as const;

export interface EmergencyMilestoneBadge {
  thresholdPct: 25 | 50 | 75 | 100;
  achieved: boolean;
  targetAmountInr: number;
}

export interface HabitMilestonesSummary {
  checkInStreakCount: number;
  nextCheckInMilestone: number;
  onTimeSavingStreakCount: number;
  isOnTimeSavingThisMonth: boolean;
  emergencyProgressPct: number;
  emergencyMilestones: EmergencyMilestoneBadge[];
  highestEmergencyMilestonePct: number;
  celebrationKey:
    | "EMERGENCY_100"
    | "EMERGENCY_75"
    | "EMERGENCY_50"
    | "EMERGENCY_25"
    | "STREAK_MILESTONE"
    | null;
}

/**
 * Evaluates habit-based streaks and emergency fund milestones (25/50/75/100%).
 * Strictly rewards consistent planning & saving habits—never risk-taking.
 */
export function evaluateHabitsAndMilestones(params: {
  plan: GeneratedPlan;
  checkInStreakCount?: number;
  onTimeSavingStreakCount?: number;
  actualMonthlySavingInr?: number;
}): HabitMilestonesSummary {
  const {
    plan,
    checkInStreakCount = 0,
    onTimeSavingStreakCount = 0,
    actualMonthlySavingInr,
  } = params;

  const target = plan.cashFlow.emergencyFundTargetInr;
  const liquid = plan.cashFlow.liquidAssetsInr;
  const rawPct = target > 0 ? (liquid / target) * 100 : 100;
  const emergencyProgressPct = Math.max(0, Math.min(100, roundInr(rawPct)));

  const emergencyMilestones: EmergencyMilestoneBadge[] =
    EMERGENCY_MILESTONE_THRESHOLDS.map((thresholdPct) => ({
      thresholdPct,
      achieved: emergencyProgressPct >= thresholdPct,
      targetAmountInr: roundInr((target * thresholdPct) / 100),
    }));

  const highestEmergencyMilestonePct = emergencyMilestones.reduce(
    (highest, m) => (m.achieved ? m.thresholdPct : highest),
    0
  );

  const effectiveSaving =
    actualMonthlySavingInr ?? Math.max(0, plan.cashFlow.monthlySurplusInr);
  const isOnTimeSavingThisMonth =
    effectiveSaving >= plan.totalRequiredBaseSipInr &&
    plan.totalRequiredBaseSipInr > 0;

  const nextCheckInMilestone =
    checkInStreakCount < 3 ? 3 : checkInStreakCount < 6 ? 6 : 12;

  let celebrationKey: HabitMilestonesSummary["celebrationKey"] = null;
  if (highestEmergencyMilestonePct === 100) celebrationKey = "EMERGENCY_100";
  else if (highestEmergencyMilestonePct === 75) celebrationKey = "EMERGENCY_75";
  else if (highestEmergencyMilestonePct === 50) celebrationKey = "EMERGENCY_50";
  else if (highestEmergencyMilestonePct === 25) celebrationKey = "EMERGENCY_25";
  else if (checkInStreakCount >= 3 || onTimeSavingStreakCount >= 3) {
    celebrationKey = "STREAK_MILESTONE";
  }

  return {
    checkInStreakCount: Math.max(0, roundInr(checkInStreakCount)),
    nextCheckInMilestone,
    onTimeSavingStreakCount: Math.max(0, roundInr(onTimeSavingStreakCount)),
    isOnTimeSavingThisMonth,
    emergencyProgressPct,
    emergencyMilestones,
    highestEmergencyMilestonePct,
    celebrationKey,
  };
}
