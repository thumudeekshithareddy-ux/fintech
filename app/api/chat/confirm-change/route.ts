import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { recordAuditEvent } from "@/lib/consent";
import { generatePlan } from "@/lib/finance";
import {
  loadOnboardingStateFromDatabase,
  saveOnboardingToDatabase,
} from "@/lib/onboarding/persistence";
import {
  mapOnboardingToPlannerInput,
  onboardingDataSchema,
} from "@/lib/onboarding/schema";

const confirmGoalChangeSchema = z.object({
  confirmed: z.literal(true),
  goalId: z.string().min(1),
  newTargetTodayInr: z.number().min(1_000).optional(),
  newYearsToGoal: z.number().min(0.5).max(40).optional(),
  paused: z.boolean().optional(),
  onboardingDraft: onboardingDataSchema.optional(),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = confirmGoalChangeSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const session = await getAuthenticatedSession();
    const baseDraft = session
      ? ((await loadOnboardingStateFromDatabase(session.userId)) ??
        parsed.data.onboardingDraft)
      : parsed.data.onboardingDraft;

    if (!baseDraft) {
      return NextResponse.json({ error: "NO_PLAN_TO_UPDATE" }, { status: 400 });
    }

    const updatedDraft = {
      ...baseDraft,
      goals: {
        ...baseDraft.goals,
        goals: baseDraft.goals.goals.map((g) =>
          g.id === parsed.data.goalId
            ? {
                ...g,
                targetTodayInr:
                  parsed.data.newTargetTodayInr ?? g.targetTodayInr,
                yearsToGoal: parsed.data.newYearsToGoal ?? g.yearsToGoal,
              }
            : g
        ),
      },
    };

    if (session) {
      const saved = await saveOnboardingToDatabase({
        userId: session.userId,
        draft: updatedDraft,
        completePlan: true,
      });
      await recordAuditEvent({
        userId: session.userId,
        action: "BUDDY_GOAL_CHANGE_CONFIRMED",
        entityType: "Goal",
        entityId: parsed.data.goalId,
        actorType: "USER",
        metadata: {
          newTargetTodayInr: parsed.data.newTargetTodayInr ?? null,
          newYearsToGoal: parsed.data.newYearsToGoal ?? null,
        },
      });
      return NextResponse.json({
        ok: true,
        updatedDraft,
        plan: saved.plan,
      });
    }

    const plan = generatePlan(mapOnboardingToPlannerInput(updatedDraft));
    return NextResponse.json({
      ok: true,
      updatedDraft,
      plan,
    });
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
