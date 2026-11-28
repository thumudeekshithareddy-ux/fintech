import { describe, expect, it } from "vitest";
import {
  buildRentVsBuyComparison,
  comparePlans,
  generatePlan,
  rescheduleGoalOnTimeline,
  simulateExploration,
  type PlannerProfileInput,
} from "@/lib/finance";

const SAMPLE_PROFILE: PlannerProfileInput = {
  monthlyIncomeInr: 150_000,
  monthlyExpensesInr: 50_000,
  liquidAssetsInr: 1_400_000,
  debts: [],
  insurance: {
    adultsCount: 1,
    dependentsCount: 1,
    existingTermLifeCoverInr: 15_000_000,
    existingHealthCoverInr: 750_000,
  },
  goals: [
    {
      id: "g-car",
      title: "Family Car",
      targetTodayInr: 800_000,
      yearsToGoal: 3,
      priority: 1,
    },
    {
      id: "g-edu",
      title: "Child College",
      targetTodayInr: 1_500_000,
      yearsToGoal: 8,
      priority: 2,
    },
  ],
  retirement: {
    currentAge: 32,
    retirementAge: 60,
    monthlyExpensesTodayInr: 50_000,
  },
};

describe("Scenario Comparison (Plan A vs Plan B) & Interactive Goal Timeline", () => {
  it("compares Rent & Invest (Plan A) vs Buy a Home (Plan B) across cash flow, goals, and 5/10/20y net worth", () => {
    const basePlan = generatePlan(SAMPLE_PROFILE);
    const comp = buildRentVsBuyComparison({
      basePlan,
      homeBudgetInr: 6_000_000,
      monthlyRentInr: 28_000,
      baseYear: 2026,
    });

    // Plan B adds a home loan EMI -> lower monthly surplus than Plan A (renting)
    expect(comp.planB.cashFlow.monthlyEmiInr).toBeGreaterThan(
      comp.planA.cashFlow.monthlyEmiInr
    );
    expect(comp.deltasBMinusA.monthlySurplusDeltaInr).toBeLessThan(0);

    // Net worth at 5, 10, 20 years has monotonic low <= base <= high
    for (const horizon of [
      comp.planA.netWorthAtHorizons.y5,
      comp.planA.netWorthAtHorizons.y10,
      comp.planA.netWorthAtHorizons.y20,
      comp.planB.netWorthAtHorizons.y5,
      comp.planB.netWorthAtHorizons.y10,
      comp.planB.netWorthAtHorizons.y20,
    ]) {
      expect(horizon.netWorthInr.low).toBeLessThanOrEqual(
        horizon.netWorthInr.base
      );
      expect(horizon.netWorthInr.base).toBeLessThanOrEqual(
        horizon.netWorthInr.high
      );
    }

    // Plan B includes remaining mortgage debt at year 5 & 10, fully paid off by year 20
    expect(comp.planB.netWorthAtHorizons.y5.remainingDebtInr).toBeGreaterThan(
      0
    );
    expect(comp.planB.netWorthAtHorizons.y20.remainingDebtInr).toBe(0);

    // Assumptions included on both plans
    expect(comp.planA.assumptions.generalInflationPct).toBe(6);
    expect(comp.planB.assumptions.generalInflationPct).toBe(6);
  });

  it("compares two arbitrary scenarios cleanly with comparePlans", () => {
    const planA = generatePlan(SAMPLE_PROFILE);
    const simB = simulateExploration({
      basePlan: planA,
      events: [{ id: "r", type: "RAISE", title: "Raise", incomeDeltaPct: 20 }],
    });
    const comp = comparePlans({
      planA,
      labelA: "Current Plan",
      planB: simB.afterPlan,
      labelB: "With 20% Raise",
      baseYear: 2026,
    });

    expect(comp.deltasBMinusA.monthlySurplusDeltaInr).toBe(30_000);
    expect(comp.deltasBMinusA.netWorth20YrDeltaInr.base).toBeGreaterThan(0);
    expect(comp.planA.goalCompletions).toHaveLength(2);
    expect(comp.planB.goalCompletions).toHaveLength(2);
  });

  it("reschedules a goal on the timeline, recalculates SIP, and shows impact on other goals", () => {
    // Tight surplus profile so pulling priority-1 goal closer impacts priority-2 goal allocation
    const tightPlan = generatePlan({
      ...SAMPLE_PROFILE,
      monthlyIncomeInr: 92_000,
      monthlyExpensesInr: 50_000, // surplus = 42,000/mo
      liquidAssetsInr: 300_000,
    });

    // Pull g-car closer from 3 years to 1 year (increases its SIP dramatically)
    const pulled = rescheduleGoalOnTimeline({
      basePlan: tightPlan,
      goalId: "g-car",
      newYearsToGoal: 1,
    });

    const originalCar = tightPlan.goals.find((g) => g.id === "g-car")!;
    expect(pulled.movedGoalAfter.requiredMonthlySipInr.base).toBeGreaterThan(
      originalCar.requiredMonthlySipInr.base
    );

    // Other goal (g-edu) suffers reduced allocation and delay
    expect(pulled.otherGoalImpacts).toHaveLength(1);
    const eduImpact = pulled.otherGoalImpacts[0]!;
    expect(eduImpact.goalId).toBe("g-edu");
    expect(eduImpact.afterAllocatedMonthlyInr).toBeLessThan(
      eduImpact.beforeAllocatedMonthlyInr
    );
    expect(eduImpact.movesByMonths.base).toBeGreaterThan(0);
  });
});
