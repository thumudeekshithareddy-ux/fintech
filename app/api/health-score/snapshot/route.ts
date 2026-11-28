import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/lib/generated/prisma/client";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { recordAuditEvent } from "@/lib/consent";
import { getPrisma } from "@/lib/db/prisma";
import { calculateHealthScore, generatePlan } from "@/lib/finance";
import {
  mapOnboardingToPlannerInput,
  onboardingDataSchema,
} from "@/lib/onboarding/schema";

const snapshotBodySchema = z.object({
  actualMonthlySavingInr: z.number().min(0).max(100_000_000),
  monthKey: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  onboardingDraft: onboardingDataSchema,
});

export async function POST(request: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const json = await request.json();
    const parsed = snapshotBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const monthKey =
      parsed.data.monthKey ?? new Date().toISOString().slice(0, 7);
    const plan = generatePlan(
      mapOnboardingToPlannerInput(parsed.data.onboardingDraft)
    );
    const healthScore = calculateHealthScore({
      cashFlow: plan.cashFlow,
      insuranceGaps: plan.insuranceGaps,
      debts: plan.inputSnapshot.debts,
      highInterestDebtThresholdPct:
        plan.assumptions.highInterestDebtThresholdPct,
      goals: plan.goals,
      prioritizedActions: plan.prioritizedActions,
      actualMonthlySavingInr: parsed.data.actualMonthlySavingInr,
    });

    const prisma = getPrisma();
    const snapshot = await prisma.healthScoreSnapshot.upsert({
      where: {
        userId_monthKey: {
          userId: session.userId,
          monthKey,
        },
      },
      create: {
        userId: session.userId,
        monthKey,
        totalScore: healthScore.totalScore,
        savingsRateScore: healthScore.savingsRateScore,
        emergencyScore: healthScore.emergencyScore,
        insuranceScore: healthScore.insuranceScore,
        debtRatioScore: healthScore.debtRatioScore,
        goalCoverageScore: healthScore.goalCoverageScore,
        topActionsJson:
          healthScore.topActions as unknown as Prisma.InputJsonValue,
        assumptionsJson: plan.assumptions as unknown as Prisma.InputJsonValue,
      },
      update: {
        totalScore: healthScore.totalScore,
        savingsRateScore: healthScore.savingsRateScore,
        emergencyScore: healthScore.emergencyScore,
        insuranceScore: healthScore.insuranceScore,
        debtRatioScore: healthScore.debtRatioScore,
        goalCoverageScore: healthScore.goalCoverageScore,
        topActionsJson:
          healthScore.topActions as unknown as Prisma.InputJsonValue,
        assumptionsJson: plan.assumptions as unknown as Prisma.InputJsonValue,
      },
    });

    await recordAuditEvent({
      userId: session.userId,
      action: "HEALTH_SCORE_SNAPSHOT_SAVED",
      entityType: "HealthScoreSnapshot",
      entityId: snapshot.id,
      actorType: "USER",
      metadata: { monthKey, totalScore: healthScore.totalScore },
    });

    const history = await prisma.healthScoreSnapshot.findMany({
      where: { userId: session.userId },
      orderBy: { monthKey: "asc" },
      take: 12,
    });

    return NextResponse.json({
      ok: true,
      snapshot,
      healthScore,
      history,
    });
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
