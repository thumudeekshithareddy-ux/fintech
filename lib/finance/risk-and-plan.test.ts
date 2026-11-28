import { describe, expect, it } from "vitest";
import {
  generatePlan,
  runWhatIf,
  scoreRiskProfile,
  type PlannerProfileInput,
} from "@/lib/finance";

describe("risk questionnaire, prioritization, generatePlan, and runWhatIf", () => {
  it("scores risk questionnaire into conservative, moderate, and aggressive buckets", () => {
    const conservative = scoreRiskProfile({
      horizonYears: 4,
      incomeStabilityScore: 1,
      drawdownComfortScore: 1,
      investingExperienceScore: 1,
      emergencyReadinessScore: 1,
      timelineFlexibilityScore: 1,
    });
    expect(conservative.profile).toBe("CONSERVATIVE");

    const moderate = scoreRiskProfile({
      horizonYears: 7,
      incomeStabilityScore: 3,
      drawdownComfortScore: 3,
      investingExperienceScore: 3,
      emergencyReadinessScore: 3,
      timelineFlexibilityScore: 3,
    });
    expect(moderate.profile).toBe("MODERATE");

    const aggressive = scoreRiskProfile({
      horizonYears: 15,
      incomeStabilityScore: 5,
      drawdownComfortScore: 5,
      investingExperienceScore: 5,
      emergencyReadinessScore: 5,
      timelineFlexibilityScore: 5,
    });
    expect(aggressive.profile).toBe("AGGRESSIVE");

    // Allocation targets sum to 100%
    for (const res of [conservative, moderate, aggressive]) {
      const sum =
        res.allocationRange.equityPct.target +
        res.allocationRange.debtPct.target +
        res.allocationRange.goldAndCashPct.target;
      expect(sum).toBe(100);
    }

    // Guardrail overrides aggressive answers if horizon < 3 years
    const shortHorizon = scoreRiskProfile({
      horizonYears: 1.5,
      incomeStabilityScore: 5,
      drawdownComfortScore: 5,
      investingExperienceScore: 5,
      emergencyReadinessScore: 5,
    });
    expect(shortHorizon.profile).toBe("CONSERVATIVE");
    expect(shortHorizon.flags).toContain("SHORT_HORIZON_CONSERVATIVE_CAP");
  });

  it("prioritizes emergency fund -> high-interest debt -> insurance gaps -> investing goals", () => {
    const profile: PlannerProfileInput = {
      monthlyIncomeInr: 150_000,
      monthlyExpensesInr: 60_000,
      liquidAssetsInr: 120_000, // Emergency target = 3,60,000 -> gap 2,40,000
      debts: [
        {
          id: "home-loan",
          label: "Home Loan",
          outstandingInr: 2_500_000,
          emiInr: 24_000,
          annualInterestPct: 8.5, // Below 11% threshold -> not Tier 2 prepay
          remainingMonths: 180,
        },
        {
          id: "cc-debt",
          label: "Credit Card",
          outstandingInr: 120_000,
          emiInr: 6_000,
          annualInterestPct: 36, // High interest -> Tier 2 first
          remainingMonths: 12,
        },
        {
          id: "personal-loan",
          label: "Personal Loan",
          outstandingInr: 180_000,
          emiInr: 9_000,
          annualInterestPct: 14, // High interest -> Tier 2 second
          remainingMonths: 24,
        },
      ],
      insurance: {
        dependentsCount: 2,
        adultsCount: 2,
        existingTermLifeCoverInr: 0,
        existingHealthCoverInr: 300_000,
      },
      goals: [
        {
          id: "goal-car",
          title: "Family Car",
          targetTodayInr: 800_000,
          yearsToGoal: 4,
          priority: 2,
        },
        {
          id: "goal-edu",
          title: "Kids Education",
          targetTodayInr: 1_500_000,
          yearsToGoal: 12,
          priority: 1,
          inflationCategory: "EDUCATION",
        },
      ],
      retirement: {
        currentAge: 32,
        monthlyExpensesTodayInr: 60_000,
      },
      riskQuestionnaire: {
        horizonYears: 12,
        incomeStabilityScore: 4,
        drawdownComfortScore: 4,
        investingExperienceScore: 3,
        emergencyReadinessScore: 2,
      },
    };

    const plan1 = generatePlan(profile);
    const plan2 = generatePlan(profile);

    // Deterministic output
    expect(plan1).toEqual(plan2);

    // Assumptions & tax limits included
    expect(plan1.assumptions.generalInflationPct).toBe(6);
    expect(plan1.assumptions.taxReferenceLimits.section80CMaxInr).toBe(150_000);

    // Strict tier ordering
    const tiers = plan1.prioritizedActions.map((a) => a.tier);
    expect(tiers).toEqual([
      "EMERGENCY_FUND",
      "HIGH_INTEREST_DEBT",
      "HIGH_INTEREST_DEBT",
      "INSURANCE_GAP",
      "INVESTING_GOAL",
      "INVESTING_GOAL",
      "INVESTING_GOAL",
    ]);

    // Avalanche ordering inside Tier 2 (36% Credit Card before 14% Personal Loan)
    expect(plan1.prioritizedActions[1]?.id).toBe("debt-cc-debt");
    expect(plan1.prioritizedActions[2]?.id).toBe("debt-personal-loan");

    // Priority 1 goal appears before Priority 2 goal in Tier 4
    expect(plan1.prioritizedActions[4]?.id).toBe("goal-edu");
    expect(plan1.prioritizedActions[5]?.id).toBe("goal-car");

    expect(plan1.healthScore.totalScore).toBeGreaterThanOrEqual(0);
    expect(plan1.healthScore.totalScore).toBeLessThanOrEqual(100);
  });

  it("runWhatIf returns non-mutating before/after diff for every goal", () => {
    const basePlan = generatePlan({
      monthlyIncomeInr: 120_000,
      monthlyExpensesInr: 55_000,
      liquidAssetsInr: 330_000,
      goals: [
        {
          id: "g1",
          title: "Home Down Payment",
          targetTodayInr: 1_200_000,
          yearsToGoal: 5,
          priority: 1,
        },
        {
          id: "g2",
          title: "Europe Trip",
          targetTodayInr: 400_000,
          yearsToGoal: 3,
          priority: 2,
        },
      ],
      retirement: {
        currentAge: 30,
        retirementAge: 60,
        monthlyExpensesTodayInr: 55_000,
      },
    });

    const beforeSnapshot = JSON.stringify(basePlan);

    const diff = runWhatIf(basePlan, {
      monthlyIncomeDeltaInr: 15_000,
      monthlyExpenseDeltaInr: -5_000,
      goalOverrides: [
        { goalId: "g1", delayYears: 2 },
        { goalId: "g2", paused: true },
      ],
      retirementAgeOverride: 58,
    });

    // Original plan not mutated
    expect(JSON.stringify(basePlan)).toBe(beforeSnapshot);

    // Summary deltas reflect income +15k and expense -5k -> surplus +20k
    expect(diff.summaryDeltas.monthlySurplusDeltaInr).toBe(20_000);
    expect(diff.after.monthlySurplusInr).toBe(
      diff.before.monthlySurplusInr + 20_000
    );

    // Every goal present in diff
    expect(diff.goalDiffs).toHaveLength(2);
    const g1Diff = diff.goalDiffs.find((g) => g.goalId === "g1");
    const g2Diff = diff.goalDiffs.find((g) => g.goalId === "g2");

    // Delaying g1 by 2 years increases inflation-adjusted target but reduces required monthly SIP
    expect(g1Diff?.deltas.inflationAdjustedTargetDeltaInr).toBeGreaterThan(0);
    expect(g1Diff?.deltas.baseRequiredSipDeltaInr).toBeLessThan(0);

    // Pausing g2 drops required & allocated SIP to 0 and changes status
    expect(g2Diff?.after.fundingStatus).toBe("PAUSED");
    expect(g2Diff?.statusChanged).toBe(true);
    expect(g2Diff?.deltas.baseRequiredSipDeltaInr).toBeLessThan(0);

    // Retiring 2 years earlier (58 vs 60) leaves 2 fewer years of accumulation
    // and adds 2 years of retirement, increasing required monthly SIP (while nominal
    // corpus at age 58 is slightly lower due to 2 fewer years of pre-retirement inflation).
    expect(diff.retirementDiff?.corpusBaseDeltaInr).toBeLessThan(0);
    expect(diff.retirementDiff?.requiredBaseSipDeltaInr).toBeGreaterThan(0);
  });
});
