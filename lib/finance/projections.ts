import { roundInr } from "./assumptions";
import { futureValueLumpSum, futureValueStepUpSip } from "./goals";
import type {
  GeneratedPlan,
  GoalCalculationResult,
  ProjectionTimelinePoint,
} from "./types";

/**
 * Builds deterministic year-by-year Low / Base / High projection series for a
 * single goal or across all active goals in a plan. Never throws.
 */
export function buildGoalProjectionTimeline(
  goal: GoalCalculationResult
): ProjectionTimelinePoint[] {
  const maxYears = Math.max(1, Math.ceil(goal.yearsToGoal));
  const points: ProjectionTimelinePoint[] = [];

  for (let year = 0; year <= maxYears; year++) {
    const months = Math.min(goal.monthsToGoal, year * 12);
    const lowInr = roundInr(
      futureValueLumpSum(
        goal.existingAllocatedInr,
        goal.returnBandUsedPct.low,
        months
      ) +
        futureValueStepUpSip(
          goal.requiredStepUpInitialSipInr.base,
          goal.annualStepUpPctUsed,
          goal.returnBandUsedPct.low,
          months
        )
    );
    const baseInr = roundInr(
      futureValueLumpSum(
        goal.existingAllocatedInr,
        goal.returnBandUsedPct.base,
        months
      ) +
        futureValueStepUpSip(
          goal.requiredStepUpInitialSipInr.base,
          goal.annualStepUpPctUsed,
          goal.returnBandUsedPct.base,
          months
        )
    );
    const highInr = roundInr(
      futureValueLumpSum(
        goal.existingAllocatedInr,
        goal.returnBandUsedPct.high,
        months
      ) +
        futureValueStepUpSip(
          goal.requiredStepUpInitialSipInr.base,
          goal.annualStepUpPctUsed,
          goal.returnBandUsedPct.high,
          months
        )
    );

    points.push({
      year,
      label: `Yr ${year}`,
      lowInr,
      baseInr,
      highInr,
      targetInr: goal.inflationAdjustedTargetInr,
    });
  }

  return points;
}

/**
 * Aggregates Low / Base / High projection trajectories across all active goals.
 */
export function buildPlanProjectionTimeline(
  plan: GeneratedPlan
): ProjectionTimelinePoint[] {
  const activeGoals = plan.goals.filter((g) => !g.paused);
  if (activeGoals.length === 0) {
    return [
      {
        year: 0,
        label: "Yr 0",
        lowInr: plan.cashFlow.liquidAssetsInr,
        baseInr: plan.cashFlow.liquidAssetsInr,
        highInr: plan.cashFlow.liquidAssetsInr,
        targetInr: plan.cashFlow.emergencyFundTargetInr,
      },
    ];
  }

  const maxYears = Math.max(
    1,
    ...activeGoals.map((g) => Math.ceil(g.yearsToGoal))
  );
  const perGoalTimelines = activeGoals.map((g) =>
    buildGoalProjectionTimeline(g)
  );
  const totalTarget = activeGoals.reduce(
    (sum, g) => sum + g.inflationAdjustedTargetInr,
    0
  );

  const combined: ProjectionTimelinePoint[] = [];
  for (let year = 0; year <= maxYears; year++) {
    let lowSum = 0;
    let baseSum = 0;
    let highSum = 0;

    for (const timeline of perGoalTimelines) {
      const point = timeline[Math.min(year, timeline.length - 1)];
      if (point) {
        lowSum += point.lowInr;
        baseSum += point.baseInr;
        highSum += point.highInr;
      }
    }

    combined.push({
      year,
      label: `Yr ${year}`,
      lowInr: roundInr(lowSum),
      baseInr: roundInr(baseSum),
      highInr: roundInr(highSum),
      targetInr: roundInr(totalTarget),
    });
  }

  return combined;
}
