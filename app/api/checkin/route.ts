import { NextResponse } from "next/server";
import type { Prisma } from "@/lib/generated/prisma/client";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { recordAuditEvent } from "@/lib/consent";
import { encryptField } from "@/lib/db/crypto";
import { getPrisma } from "@/lib/db/prisma";
import {
  applyMonthlyCheckIn,
  monthlyCheckInBodySchema,
} from "@/lib/checkin/processor";
import { saveOnboardingToDatabase } from "@/lib/onboarding/persistence";

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = monthlyCheckInBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const session = await getAuthenticatedSession();
    let streakCount = 1;

    if (session) {
      const prisma = getPrisma();
      const existingStreak = await prisma.streak.findUnique({
        where: {
          userId_streakType: {
            userId: session.userId,
            streakType: "MONTHLY_CHECKIN",
          },
        },
      });
      const monthKey =
        parsed.data.monthKey ?? new Date().toISOString().slice(0, 7);
      streakCount =
        existingStreak?.lastCompletedMonth === monthKey
          ? existingStreak.currentCount
          : (existingStreak?.currentCount ?? 0) + 1;
    }

    const outcome = applyMonthlyCheckIn({
      input: parsed.data,
      streakCount,
    });

    if (session) {
      const prisma = getPrisma();
      await saveOnboardingToDatabase({
        userId: session.userId,
        draft: outcome.updatedDraft,
        completePlan: true,
      });

      const activePlan = await prisma.plan.findFirst({
        where: { userId: session.userId, isActive: true },
        orderBy: { createdAt: "desc" },
      });

      await prisma.$transaction(async (tx) => {
        await tx.checkIn.upsert({
          where: {
            userId_monthKey: {
              userId: session.userId,
              monthKey: outcome.summary.monthKey,
            },
          },
          create: {
            userId: session.userId,
            planId: activePlan?.id,
            monthKey: outcome.summary.monthKey,
            actualSavingsInr: parsed.data.actualMonthlySavingInr,
            actualExpensesInr: outcome.afterPlan.cashFlow.monthlyExpensesInr,
            goalContributionsJson: outcome.afterPlan
              .prioritizedActions as unknown as Prisma.InputJsonValue,
            mood: parsed.data.mood,
            notesEncrypted: parsed.data.notes
              ? encryptField(parsed.data.notes)
              : null,
          },
          update: {
            actualSavingsInr: parsed.data.actualMonthlySavingInr,
            actualExpensesInr: outcome.afterPlan.cashFlow.monthlyExpensesInr,
            goalContributionsJson: outcome.afterPlan
              .prioritizedActions as unknown as Prisma.InputJsonValue,
            mood: parsed.data.mood,
            notesEncrypted: parsed.data.notes
              ? encryptField(parsed.data.notes)
              : null,
            completedAt: new Date(),
          },
        });

        await tx.streak.upsert({
          where: {
            userId_streakType: {
              userId: session.userId,
              streakType: "MONTHLY_CHECKIN",
            },
          },
          create: {
            userId: session.userId,
            streakType: "MONTHLY_CHECKIN",
            currentCount: streakCount,
            longestCount: streakCount,
            lastCompletedMonth: outcome.summary.monthKey,
          },
          update: {
            currentCount: streakCount,
            longestCount: { set: streakCount },
            lastCompletedMonth: outcome.summary.monthKey,
          },
        });
      });

      await recordAuditEvent({
        userId: session.userId,
        action: "MONTHLY_CHECKIN_COMPLETED",
        entityType: "CheckIn",
        actorType: "USER",
        metadata: {
          monthKey: outcome.summary.monthKey,
          healthScoreAfter: outcome.summary.afterHealthScore,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      ...outcome,
      streakCount,
    });
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
