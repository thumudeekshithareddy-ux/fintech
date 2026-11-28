/**
 * Pure, deterministic financial calculation engine for FutureBuddy.
 *
 * Architectural boundary:
 * - Zero React, Next.js UI, Prisma, DB, network, or LLM imports allowed here.
 * - Edge cases emit explicit status flags and never throw.
 */

export {
  DEFAULT_ASSUMPTIONS,
  FINANCE_ENGINE_VERSION,
  getInflationPctForCategory,
  inferRiskBucket,
  resolveAssumptions,
} from "./assumptions";

export { calculateCashFlowMetrics } from "./cashflow";

export {
  calculateGoalPlan,
  futureValueLumpSum,
  futureValueSip,
  futureValueStepUpSip,
  inflateTarget,
  solveRequiredMonthlySip,
  solveRequiredStepUpSip,
} from "./goals";

export {
  calculateAnnuityCorpusRequired,
  calculateRetirementCorpus,
} from "./retirement";

export { scoreRiskProfile } from "./risk";

export { calculateHealthScore } from "./health-score";

export {
  buildGoalProjectionTimeline,
  buildPlanProjectionTimeline,
} from "./projections";

export { assessInsuranceGaps, prioritizeAndAllocate } from "./prioritize";

export { generatePlan, runWhatIf } from "./plan";

export {
  PRESET_EVENT_DEFAULTS,
  applyLifeEventToProfile,
  estimateMonthsToGoal,
  simulateExploration,
} from "./life-events";

export {
  buildRentVsBuyComparison,
  comparePlans,
  estimateRemainingDebtPrincipal,
  projectNetWorthAtYear,
  rescheduleGoalOnTimeline,
} from "./comparison";

export {
  evaluateProactiveNudges,
  type ProactiveNudge,
  type ProactiveNudgeType,
} from "./nudges";

export {
  CONFIGURABLE_TAX_LIMITS_BY_FY,
  evaluateTaxSavingNudges,
  resolveIndianFinancialYear,
  type TaxNudgeInput,
  type TaxNudgeItem,
  type TaxSavingNudgesResult,
  type TaxSectionLimits,
  type TaxSectionProgress,
} from "./tax-nudges";

export {
  EMERGENCY_MILESTONE_THRESHOLDS,
  evaluateHabitsAndMilestones,
  type EmergencyMilestoneBadge,
  type HabitMilestonesSummary,
} from "./gamification";

export {
  evaluateScheduledNotifications,
  type NotificationPreferenceFlags,
  type ScheduledJobType,
  type ScheduledNotificationSpec,
} from "./notifications-schedule";

export type * from "./types";
