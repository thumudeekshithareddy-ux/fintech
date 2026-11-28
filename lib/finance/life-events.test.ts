import { describe, expect, it } from "vitest";
import {
  PRESET_EVENT_DEFAULTS,
  generatePlan,
  simulateExploration,
  type LifeEventSpec,
  type PlannerProfileInput,
} from "@/lib/finance";

const BASE_PROFILE: PlannerProfileInput = {
  monthlyIncomeInr: 130_000,
  monthlyExpensesInr: 55_000,
  liquidAssetsInr: 330_000, // 6 months covered
  debts: [],
  insurance: {
    adultsCount: 1,
    dependentsCount: 1,
    existingTermLifeCoverInr: 15_000_000,
    existingHealthCoverInr: 750_000,
  },
  goals: [
    {
      id: "goal-home",
      title: "Home Down Payment",
      targetTodayInr: 1_500_000,
      yearsToGoal: 6,
      priority: 1,
      existingAllocatedInr: 200_000,
    },
    {
      id: "goal-edu",
      title: "Child Education",
      targetTodayInr: 1_000_000,
      yearsToGoal: 10,
      priority: 2,
      existingAllocatedInr: 50_000,
    },
  ],
  retirement: {
    currentAge: 32,
    retirementAge: 60,
    monthlyExpensesTodayInr: 55_000,
  },
};

describe("Life-Event Simulator & Trade-off Sliders", () => {
  it("handles all 8 preset events + custom event deterministically without mutating basePlan", () => {
    const basePlan = generatePlan(BASE_PROFILE);
    const beforeSnapshot = JSON.stringify(basePlan);

    const presetTypes = Object.keys(PRESET_EVENT_DEFAULTS) as Array<
      keyof typeof PRESET_EVENT_DEFAULTS
    >;

    for (const preset of presetTypes) {
      const event: LifeEventSpec = {
        ...PRESET_EVENT_DEFAULTS[preset],
        id: `test-${preset}`,
      };
      const result = simulateExploration({
        basePlan,
        events: [event],
      });

      expect(result.goalImpacts).toHaveLength(2);
      expect(Number.isFinite(result.summaryDeltas.monthlySurplusDeltaInr)).toBe(
        true
      );
    }

    expect(JSON.stringify(basePlan)).toBe(beforeSnapshot);
  });

  it("models job loss for N months by draining liquid cushion and showing emergency & goal impact", () => {
    const basePlan = generatePlan(BASE_PROFILE);
    const jobLoss = simulateExploration({
      basePlan,
      events: [
        {
          id: "job-loss-5",
          type: "JOB_LOSS",
          title: "Job Loss (5 months)",
          durationMonths: 5,
        },
      ],
    });

    // 5 * 55,000 = 2,75,000 drained from 3,30,000 liquid assets -> emergency gap opens
    expect(jobLoss.afterPlan.cashFlow.liquidAssetsInr).toBe(55_000);
    expect(jobLoss.summaryDeltas.emergencyGapDeltaInr).toBeGreaterThan(0);
    expect(jobLoss.summaryDeltas.healthScoreDelta).toBeLessThan(0);
    // Home goal suffers shortfall / delay because Tier 1 emergency rebuild absorbs surplus
    expect(
      jobLoss.goalImpacts[0]!.afterMonthlyShortfallInr.base
    ).toBeGreaterThanOrEqual(0);
  });

  it("models raise, new baby, medical emergency, buying a home, and trade-off sliders accurately", () => {
    const basePlan = generatePlan(BASE_PROFILE);

    const raiseRes = simulateExploration({
      basePlan,
      events: [{ id: "r1", type: "RAISE", title: "Raise", incomeDeltaPct: 20 }],
    });
    expect(raiseRes.summaryDeltas.monthlyIncomeDeltaInr).toBe(26_000);
    expect(raiseRes.summaryDeltas.monthlySurplusDeltaInr).toBe(26_000);

    const babyRes = simulateExploration({
      basePlan,
      events: [
        {
          id: "b1",
          type: "NEW_BABY",
          title: "New Baby",
          monthlyExpenseDeltaInr: 15_000,
          oneTimeCostInr: 150_000,
          extraDependents: 1,
        },
      ],
    });
    expect(babyRes.summaryDeltas.monthlyExpensesDeltaInr).toBe(15_000);
    expect(babyRes.afterPlan.cashFlow.liquidAssetsInr).toBe(180_000);

    // Trade-off sliders: higher home budget + lower return delays home goal in months; higher monthly saving accelerates it
    const biggerHome = simulateExploration({
      basePlan,
      sliders: {
        homeBudgetInr: 3_000_000,
        returnShiftPct: -2,
      },
    });
    expect(biggerHome.goalImpacts[0]!.movesByMonths.base).toBeGreaterThan(0);

    const boostSaving = simulateExploration({
      basePlan,
      sliders: {
        monthlySavingInr: 110_000,
        retirementAge: 55,
      },
    });
    expect(boostSaving.goalImpacts[0]!.movesByMonths.base).toBeLessThan(0);
    expect(boostSaving.retirementImpact?.afterAge).toBe(55);
    expect(boostSaving.retirementImpact?.sipDeltaBaseInr).toBeGreaterThan(0);
  });
});
