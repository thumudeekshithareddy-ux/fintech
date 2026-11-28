import { NextResponse } from "next/server";
import type { Prisma } from "@/lib/generated/prisma/client";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db/prisma";
import { generatePlan } from "@/lib/finance";
import { loadOnboardingStateFromDatabase } from "@/lib/onboarding/persistence";
import { mapOnboardingToPlannerInput } from "@/lib/onboarding/schema";

export async function GET() {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const prisma = getPrisma();
  const draft = await loadOnboardingStateFromDatabase(session.userId);
  if (!draft) {
    return NextResponse.json({
      ok: true,
      hasPlan: false,
      draft: null,
      plan: null,
      snapshots: [],
    });
  }

  const plan = generatePlan(mapOnboardingToPlannerInput(draft));
  const currentMonthKey = new Date().toISOString().slice(0, 7);

  // Ensure current month has a HealthScoreSnapshot stored
  await prisma.healthScoreSnapshot.upsert({
    where: {
      userId_monthKey: {
        userId: session.userId,
        monthKey: currentMonthKey,
      },
    },
    create: {
      userId: session.userId,
      monthKey: currentMonthKey,
      totalScore: plan.healthScore.totalScore,
      savingsRateScore: plan.healthScore.savingsRateScore,
      emergencyScore: plan.healthScore.emergencyScore,
      insuranceScore: plan.healthScore.insuranceScore,
      debtRatioScore: plan.healthScore.debtRatioScore,
      goalCoverageScore: plan.healthScore.goalCoverageScore,
      topActionsJson: plan.healthScore
        .topActions as unknown as Prisma.InputJsonValue,
      assumptionsJson: plan.assumptions as unknown as Prisma.InputJsonValue,
    },
    update: {},
  });

  const snapshots = await prisma.healthScoreSnapshot.findMany({
    where: { userId: session.userId },
    orderBy: { monthKey: "asc" },
    take: 12,
  });

  return NextResponse.json({
    ok: true,
    hasPlan: true,
    draft,
    plan,
    snapshots,
  });
}
