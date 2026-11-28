import { describe, expect, it } from "vitest";
import {
  buildGoalProjectionTimeline,
  buildPlanProjectionTimeline,
  calculateHealthScore,
  generatePlan,
} from "@/lib/finance";

describe("Plan Health Score (0-100) and projection timelines", () => {
  it("scores all 5 components (0-20 each) and sums exactly to totalScore", () => {
    const plan = generatePlan({
      monthlyIncomeInr: 120_000,
      monthlyExpensesInr: 50_000,
      liquidAssetsInr: 150_000, // 3 of 6 months -> 10/20
      debts: [
        {
          id: "cc-1",
          label: "Credit Card",
          outstandingInr: 60_000,
          emiInr: 6_000,
          annualInterestPct: 36,
          remainingMonths: 12,
        },
      ],
      insurance: {
        adultsCount: 1,
        dependentsCount: 1,
        existingTermLifeCoverInr: 0,
        existingHealthCoverInr: 500_000,
      },
      goals: [
        {
          id: "g1",
          title: "Home Down Payment",
          targetTodayInr: 1_500_000,
          yearsToGoal: 6,
          priority: 1,
          existingAllocatedInr: 300_000,
        },
      ],
    });

    const hs = plan.healthScore;
    expect(hs.components).toHaveLength(5);
    const sum =
      hs.emergencyScore +
      hs.insuranceScore +
      hs.debtRatioScore +
      hs.savingsRateScore +
      hs.goalCoverageScore;
    expect(hs.totalScore).toBe(sum);
    expect(hs.totalScore).toBeGreaterThanOrEqual(0);
    expect(hs.totalScore).toBeLessThanOrEqual(100);

    // Top 3 actions sorted descending by pointsGain, max 3
    expect(hs.topActions.length).toBeGreaterThan(0);
    expect(hs.topActions.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < hs.topActions.length; i++) {
      expect(hs.topActions[i - 1]!.pointsGain).toBeGreaterThanOrEqual(
        hs.topActions[i]!.pointsGain
      );
    }
  });

  it("predicts exact pointsGain when fixing an individual pillar", () => {
    const basePlan = generatePlan({
      monthlyIncomeInr: 100_000,
      monthlyExpensesInr: 50_000,
      liquidAssetsInr: 0, // 0 emergency coverage -> 0/20 emergencyScore -> +20 gain available
      insurance: {
        adultsCount: 1,
        dependentsCount: 0,
        existingHealthCoverInr: 500_000,
      },
      goals: [
        {
          id: "g1",
          title: "Car",
          targetTodayInr: 600_000,
          yearsToGoal: 4,
          priority: 1,
        },
      ],
    });

    const emergencyAction = basePlan.healthScore.topActions.find(
      (a) => a.componentId === "EMERGENCY_FUND"
    );
    expect(emergencyAction).toBeDefined();
    expect(emergencyAction?.pointsGain).toBe(20);

    // Actually fix emergency fund to 6 months (3,00,000) and recompute
    const improvedPlan = generatePlan({
      ...basePlan.inputSnapshot,
      liquidAssetsInr: 300_000,
    });
    expect(improvedPlan.healthScore.emergencyScore).toBe(20);
    expect(
      improvedPlan.healthScore.totalScore - basePlan.healthScore.totalScore
    ).toBeGreaterThanOrEqual(emergencyAction!.pointsGain);
  });

  it("reaches 100/100 with zero improvement actions when all 5 pillars are strong", () => {
    const strongPlan = generatePlan({
      monthlyIncomeInr: 200_000,
      monthlyExpensesInr: 60_000,
      liquidAssetsInr: 400_000, // > 6 months
      debts: [],
      insurance: {
        adultsCount: 1,
        dependentsCount: 1,
        existingTermLifeCoverInr: 30_000_000,
        existingHealthCoverInr: 1_000_000,
      },
      goals: [
        {
          id: "g1",
          title: "Goal",
          targetTodayInr: 1_000_000,
          yearsToGoal: 5,
          priority: 1,
          existingAllocatedInr: 1_500_000, // already funded
        },
      ],
    });

    expect(strongPlan.healthScore.totalScore).toBe(100);
    expect(strongPlan.healthScore.topActions).toEqual([]);
  });

  it("scores zero safely on stressed income/high debt and reflects actualMonthlySavingInr", () => {
    const stressedPlan = generatePlan({
      monthlyIncomeInr: 100_000,
      monthlyExpensesInr: 70_000,
      liquidAssetsInr: 0,
      debts: [
        {
          id: "d1",
          label: "High-Rate Loan",
          outstandingInr: 500_000,
          emiInr: 55_000, // 55% DTI + high interest -> 0/20 debt score
          annualInterestPct: 16,
          remainingMonths: 12,
        },
      ],
      insurance: { adultsCount: 1, dependentsCount: 1 },
      goals: [
        {
          id: "g1",
          title: "Goal",
          targetTodayInr: 500_000,
          yearsToGoal: 3,
          priority: 1,
        },
      ],
    });

    expect(stressedPlan.healthScore.totalScore).toBe(0);
    expect(stressedPlan.healthScore.topActions).toHaveLength(3);

    const zeroIncomePlan = generatePlan({
      monthlyIncomeInr: 0,
      monthlyExpensesInr: 40_000,
      liquidAssetsInr: 0,
      insurance: { adultsCount: 1, dependentsCount: 1 },
    });
    expect(zeroIncomePlan.healthScore.savingsRateScore).toBe(0);
    expect(zeroIncomePlan.healthScore.emergencyScore).toBe(0);
    expect(Number.isFinite(zeroIncomePlan.healthScore.totalScore)).toBe(true);

    // Override actual monthly saving on a positive-income plan
    const normalPlan = generatePlan({
      monthlyIncomeInr: 100_000,
      monthlyExpensesInr: 50_000,
      liquidAssetsInr: 300_000,
      goals: [
        {
          id: "g1",
          title: "Goal",
          targetTodayInr: 600_000,
          yearsToGoal: 5,
          priority: 1,
        },
      ],
    });
    const lowActual = calculateHealthScore({
      cashFlow: normalPlan.cashFlow,
      insuranceGaps: normalPlan.insuranceGaps,
      goals: normalPlan.goals,
      prioritizedActions: normalPlan.prioritizedActions,
      actualMonthlySavingInr: 5_000,
    });
    const highActual = calculateHealthScore({
      cashFlow: normalPlan.cashFlow,
      insuranceGaps: normalPlan.insuranceGaps,
      goals: normalPlan.goals,
      prioritizedActions: normalPlan.prioritizedActions,
      actualMonthlySavingInr: 35_000,
    });
    expect(highActual.savingsRateScore).toBeGreaterThan(
      lowActual.savingsRateScore
    );
    expect(highActual.totalScore).toBeGreaterThan(lowActual.totalScore);
  });

  it("builds monotonic Low <= Base <= High projection timelines", () => {
    const plan = generatePlan({
      monthlyIncomeInr: 120_000,
      monthlyExpensesInr: 50_000,
      liquidAssetsInr: 300_000,
      goals: [
        {
          id: "g1",
          title: "Education",
          targetTodayInr: 1_000_000,
          yearsToGoal: 5,
          priority: 1,
          existingAllocatedInr: 100_000,
        },
      ],
    });

    const goalSeries = buildGoalProjectionTimeline(plan.goals[0]!);
    const planSeries = buildPlanProjectionTimeline(plan);

    expect(goalSeries).toHaveLength(6); // Yr 0..5
    expect(planSeries).toHaveLength(6);

    for (const point of planSeries) {
      expect(point.lowInr).toBeLessThanOrEqual(point.baseInr);
      expect(point.baseInr).toBeLessThanOrEqual(point.highInr);
    }
  });
});
