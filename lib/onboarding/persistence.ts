import type { Prisma } from "@/lib/generated/prisma/client";
import { decryptField, encryptField } from "@/lib/db/crypto";
import { getPrisma } from "@/lib/db/prisma";
import {
  CURRENT_PRIVACY_POLICY_VERSION,
  hasActiveConsent,
  recordAuditEvent,
  recordConsentAndAudit,
} from "@/lib/consent";
import { generatePlan, type GeneratedPlan } from "@/lib/finance";
import {
  createInitialOnboardingState,
  mapOnboardingToPlannerInput,
  type OnboardingDraftState,
} from "./schema";

function mapEmploymentToIncomeCategory(
  emp: OnboardingDraftState["income"]["employmentType"]
) {
  switch (emp) {
    case "SALARIED":
      return "SALARY" as const;
    case "SELF_EMPLOYED":
      return "BUSINESS" as const;
    case "FREELANCE":
      return "FREELANCE" as const;
    default:
      return "OTHER" as const;
  }
}

export async function saveOnboardingToDatabase(params: {
  userId: string;
  draft: OnboardingDraftState;
  completePlan?: boolean;
}): Promise<{ saved: true; plan: GeneratedPlan | null }> {
  const { userId, draft, completePlan = false } = params;
  if (!draft.consentAccepted) {
    throw new Error("CONSENT_REQUIRED_BEFORE_STORAGE");
  }

  const alreadyConsented = await hasActiveConsent(
    userId,
    "PLANNING_DATA_PROCESSING"
  );
  if (!alreadyConsented) {
    await recordConsentAndAudit({
      userId,
      purpose: "PLANNING_DATA_PROCESSING",
      scope: "onboarding_financial_profile_and_goals",
      granted: true,
      policyVersion: CURRENT_PRIVACY_POLICY_VERSION,
    });
  }

  const prisma = getPrisma();
  const riskLevel = generatePlan(mapOnboardingToPlannerInput(draft))
    .riskAssessment.profile;
  const prismaRisk =
    riskLevel === "AGGRESSIVE" ? ("GROWTH" as const) : riskLevel;

  await prisma.$transaction(async (tx) => {
    await tx.profile.upsert({
      where: { userId },
      create: {
        userId,
        displayNameEncrypted: draft.income.displayName
          ? encryptField(draft.income.displayName)
          : null,
        ageBand: `${draft.income.currentAge}`,
        riskComfort: prismaRisk,
        dependentsCount: draft.income.dependentsCount,
        onboardingCompleted: completePlan,
      },
      update: {
        displayNameEncrypted: draft.income.displayName
          ? encryptField(draft.income.displayName)
          : null,
        ageBand: `${draft.income.currentAge}`,
        riskComfort: prismaRisk,
        dependentsCount: draft.income.dependentsCount,
        onboardingCompleted: completePlan,
      },
    });

    await tx.income.deleteMany({ where: { userId } });
    await tx.income.createMany({
      data: [
        {
          userId,
          label: `Primary (${draft.income.employmentType})`,
          category: mapEmploymentToIncomeCategory(draft.income.employmentType),
          monthlyAmountInr: draft.income.monthlyTakeHomeInr,
          annualGrowthPct: draft.income.annualGrowthPct,
        },
        ...(draft.income.otherMonthlyIncomeInr > 0
          ? [
              {
                userId,
                label: "Other Monthly Income",
                category: "OTHER" as const,
                monthlyAmountInr: draft.income.otherMonthlyIncomeInr,
                annualGrowthPct: draft.income.annualGrowthPct,
              },
            ]
          : []),
      ],
    });

    await tx.expense.deleteMany({ where: { userId } });
    await tx.expense.createMany({
      data: [
        {
          userId,
          label: "Essential Living Expenses",
          category: "HOUSING",
          monthlyAmountInr: draft.expenses.essentialMonthlyExpensesInr,
          essential: true,
        },
        ...(draft.expenses.lifestyleMonthlyExpensesInr > 0
          ? [
              {
                userId,
                label: "Lifestyle & Discretionary",
                category: "LIFESTYLE" as const,
                monthlyAmountInr: draft.expenses.lifestyleMonthlyExpensesInr,
                essential: false,
              },
            ]
          : []),
      ],
    });

    await tx.debt.deleteMany({ where: { userId } });
    if (!draft.debts.hasNoDebts && draft.debts.debts.length > 0) {
      await tx.debt.createMany({
        data: draft.debts.debts.map((d) => ({
          userId,
          label: d.category,
          labelEncrypted: encryptField(d.label),
          category: d.category,
          outstandingInr: d.outstandingInr,
          emiInr: d.emiInr,
          annualInterestPct: d.annualInterestPct,
          remainingMonths: d.remainingMonths,
        })),
      });
    }

    await tx.asset.deleteMany({ where: { userId } });
    await tx.asset.createMany({
      data: [
        {
          userId,
          label: "Emergency & Liquid Cash",
          bucket: "EMERGENCY_CASH",
          currentValueInr: draft.savings.emergencyLiquidInr,
          isLiquid: true,
        },
        {
          userId,
          label: "EPF / PPF / Retirement",
          bucket: "EPF_PPF",
          currentValueInr: draft.savings.retirementSavingsInr,
          isLiquid: false,
        },
        {
          userId,
          label: "Equity / Mutual Funds",
          bucket: "EQUITY_FUND",
          currentValueInr: draft.savings.equityInvestmentsInr,
          isLiquid: false,
        },
        ...(draft.savings.otherInvestmentsInr > 0
          ? [
              {
                userId,
                label: "Other Savings & Gold",
                bucket: "OTHER" as const,
                currentValueInr: draft.savings.otherInvestmentsInr,
                isLiquid: false,
              },
            ]
          : []),
      ],
    });

    await tx.goal.deleteMany({ where: { userId } });
    if (draft.goals.goals.length > 0) {
      await tx.goal.createMany({
        data: draft.goals.goals.map((g) => {
          const targetDate = new Date();
          targetDate.setMonth(
            targetDate.getMonth() + Math.round(g.yearsToGoal * 12)
          );
          return {
            userId,
            title: g.category,
            titleEncrypted: encryptField(g.title),
            category: g.category,
            targetAmountTodayInr: g.targetTodayInr,
            targetDate,
            priority: g.priority,
            inflationType: g.category === "EDUCATION" ? "EDUCATION" : "GENERAL",
            riskBucket:
              g.yearsToGoal < 3
                ? "SHORT_TERM"
                : g.yearsToGoal <= 7
                  ? "MEDIUM_TERM"
                  : "LONG_TERM",
            currentAllocatedInr: g.existingAllocatedInr,
          };
        }),
      });
    }
  });

  if (!completePlan) {
    await recordAuditEvent({
      userId,
      action: "ONBOARDING_DRAFT_SAVED",
      entityType: "Profile",
      actorType: "USER",
      metadata: { currentStep: draft.currentStep },
    });
    return { saved: true, plan: null };
  }

  const planResult = generatePlan(mapOnboardingToPlannerInput(draft));
  const nowMonthKey = new Date().toISOString().slice(0, 7);

  await prisma.$transaction(async (tx) => {
    const existingPlan = await tx.plan.findFirst({
      where: { userId, isActive: true },
      orderBy: { createdAt: "desc" },
    });

    const planRecord =
      existingPlan ??
      (await tx.plan.create({
        data: {
          userId,
          title: "Primary Goal Plan",
          isActive: true,
        },
      }));

    const latestVersion = await tx.planVersion.findFirst({
      where: { planId: planRecord.id },
      orderBy: { versionNumber: "desc" },
      select: { versionNumber: true },
    });
    const nextVersionNumber = (latestVersion?.versionNumber ?? 0) + 1;

    const version = await tx.planVersion.create({
      data: {
        planId: planRecord.id,
        versionNumber: nextVersionNumber,
        assumptionsJson:
          planResult.assumptions as unknown as Prisma.InputJsonValue,
        summaryJson: {
          cashFlow: planResult.cashFlow,
          riskAssessment: planResult.riskAssessment,
          healthScore: planResult.healthScore,
          insuranceGaps: planResult.insuranceGaps,
          statusFlags: planResult.statusFlags,
          onboardingDraft: draft,
        } as unknown as Prisma.InputJsonValue,
        allocationsJson:
          planResult.prioritizedActions as unknown as Prisma.InputJsonValue,
        lowProjectionJson: planResult.goals.map((g) => ({
          id: g.id,
          sip: g.requiredMonthlySipInr.low,
          gap: g.fundingGapInr.low,
        })) as unknown as Prisma.InputJsonValue,
        baseProjectionJson: planResult.goals.map((g) => ({
          id: g.id,
          sip: g.requiredMonthlySipInr.base,
          gap: g.fundingGapInr.base,
        })) as unknown as Prisma.InputJsonValue,
        highProjectionJson: planResult.goals.map((g) => ({
          id: g.id,
          sip: g.requiredMonthlySipInr.high,
          gap: g.fundingGapInr.high,
        })) as unknown as Prisma.InputJsonValue,
        createdBy: "USER",
      },
    });

    await tx.plan.update({
      where: { id: planRecord.id },
      data: { activeVersionId: version.id },
    });

    await tx.healthScoreSnapshot.upsert({
      where: {
        userId_monthKey: {
          userId,
          monthKey: nowMonthKey,
        },
      },
      create: {
        userId,
        planVersionId: version.id,
        monthKey: nowMonthKey,
        totalScore: planResult.healthScore.totalScore,
        savingsRateScore: planResult.healthScore.savingsRateScore,
        emergencyScore: planResult.healthScore.emergencyScore,
        insuranceScore: planResult.healthScore.insuranceScore,
        debtRatioScore: planResult.healthScore.debtRatioScore,
        goalCoverageScore: planResult.healthScore.goalCoverageScore,
        topActionsJson: planResult.healthScore
          .topActions as unknown as Prisma.InputJsonValue,
        assumptionsJson:
          planResult.assumptions as unknown as Prisma.InputJsonValue,
      },
      update: {
        planVersionId: version.id,
        totalScore: planResult.healthScore.totalScore,
        savingsRateScore: planResult.healthScore.savingsRateScore,
        emergencyScore: planResult.healthScore.emergencyScore,
        insuranceScore: planResult.healthScore.insuranceScore,
        debtRatioScore: planResult.healthScore.debtRatioScore,
        goalCoverageScore: planResult.healthScore.goalCoverageScore,
        topActionsJson: planResult.healthScore
          .topActions as unknown as Prisma.InputJsonValue,
        assumptionsJson:
          planResult.assumptions as unknown as Prisma.InputJsonValue,
      },
    });
  });

  await recordAuditEvent({
    userId,
    action: "ONBOARDING_PLAN_GENERATED",
    entityType: "Plan",
    actorType: "USER",
    metadata: { goalCount: draft.goals.goals.length },
  });

  return { saved: true, plan: planResult };
}

export async function loadOnboardingStateFromDatabase(userId: string) {
  const prisma = getPrisma();
  const [profile, incomes, expenses, debts, assets, goals, hasConsent] =
    await Promise.all([
      prisma.profile.findUnique({ where: { userId } }),
      prisma.income.findMany({ where: { userId, isActive: true } }),
      prisma.expense.findMany({ where: { userId, isActive: true } }),
      prisma.debt.findMany({ where: { userId, isActive: true } }),
      prisma.asset.findMany({ where: { userId } }),
      prisma.goal.findMany({
        where: { userId, status: "ACTIVE" },
        orderBy: { priority: "asc" },
      }),
      hasActiveConsent(userId, "PLANNING_DATA_PROCESSING"),
    ]);

  if (!profile && incomes.length === 0 && goals.length === 0) {
    return null;
  }

  const base = createInitialOnboardingState();
  base.consentAccepted = hasConsent;

  if (profile) {
    base.income.displayName = profile.displayNameEncrypted
      ? decryptField(profile.displayNameEncrypted)
      : "";
    const parsedAge = Number(profile.ageBand);
    if (Number.isFinite(parsedAge) && parsedAge >= 18) {
      base.income.currentAge = parsedAge;
    }
    base.income.dependentsCount = profile.dependentsCount;
  }

  if (incomes.length > 0) {
    const primary = incomes[0];
    base.income.monthlyTakeHomeInr = Number(primary.monthlyAmountInr);
    base.income.annualGrowthPct = Number(primary.annualGrowthPct);
    base.income.employmentType =
      primary.category === "SALARY"
        ? "SALARIED"
        : primary.category === "BUSINESS"
          ? "SELF_EMPLOYED"
          : primary.category === "FREELANCE"
            ? "FREELANCE"
            : "OTHER";
    base.income.otherMonthlyIncomeInr = incomes
      .slice(1)
      .reduce((sum, item) => sum + Number(item.monthlyAmountInr), 0);
  }

  if (expenses.length > 0) {
    base.expenses.essentialMonthlyExpensesInr = expenses
      .filter((e) => e.essential)
      .reduce((sum, e) => sum + Number(e.monthlyAmountInr), 0);
    base.expenses.lifestyleMonthlyExpensesInr = expenses
      .filter((e) => !e.essential)
      .reduce((sum, e) => sum + Number(e.monthlyAmountInr), 0);
  }

  base.debts = {
    hasNoDebts: debts.length === 0,
    debts: debts.map((d) => ({
      id: d.id,
      label: d.labelEncrypted ? decryptField(d.labelEncrypted) : d.label,
      category: d.category,
      outstandingInr: Number(d.outstandingInr),
      emiInr: Number(d.emiInr),
      annualInterestPct: Number(d.annualInterestPct),
      remainingMonths: d.remainingMonths,
    })),
  };

  if (assets.length > 0) {
    base.savings.emergencyLiquidInr = assets
      .filter((a) => a.bucket === "EMERGENCY_CASH")
      .reduce((s, a) => s + Number(a.currentValueInr), 0);
    base.savings.retirementSavingsInr = assets
      .filter((a) => a.bucket === "EPF_PPF")
      .reduce((s, a) => s + Number(a.currentValueInr), 0);
    base.savings.equityInvestmentsInr = assets
      .filter((a) => a.bucket === "EQUITY_FUND")
      .reduce((s, a) => s + Number(a.currentValueInr), 0);
    base.savings.otherInvestmentsInr = assets
      .filter(
        (a) =>
          a.bucket !== "EMERGENCY_CASH" &&
          a.bucket !== "EPF_PPF" &&
          a.bucket !== "EQUITY_FUND"
      )
      .reduce((s, a) => s + Number(a.currentValueInr), 0);
  }

  if (goals.length > 0) {
    const now = Date.now();
    base.goals.goals = goals.map((g) => {
      const years = Math.max(
        0.5,
        Math.round(
          ((g.targetDate.getTime() - now) / (1000 * 60 * 60 * 24 * 365.25)) * 2
        ) / 2
      );
      return {
        id: g.id,
        title: g.titleEncrypted ? decryptField(g.titleEncrypted) : g.title,
        category:
          g.category === "HOME" ||
          g.category === "EDUCATION" ||
          g.category === "VEHICLE" ||
          g.category === "TRAVEL" ||
          g.category === "WEDDING"
            ? g.category
            : "OTHER",
        targetTodayInr: Number(g.targetAmountTodayInr),
        yearsToGoal: years,
        priority: g.priority,
        existingAllocatedInr: Number(g.currentAllocatedInr),
        annualStepUpPct: 5,
      };
    });
  }

  return base;
}
