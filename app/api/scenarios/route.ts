import { NextResponse } from "next/server";
import type { LifeEventType, Prisma } from "@/lib/generated/prisma/client";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { recordAuditEvent } from "@/lib/consent";
import { getPrisma } from "@/lib/db/prisma";
import {
  generatePlan,
  simulateExploration,
  type PresetLifeEventType,
} from "@/lib/finance";
import { loadOnboardingStateFromDatabase } from "@/lib/onboarding/persistence";
import { mapOnboardingToPlannerInput } from "@/lib/onboarding/schema";
import { createScenarioBodySchema } from "@/lib/what-if/schema";

function mapPresetToPrismaLifeEventType(
  type: PresetLifeEventType
): LifeEventType {
  switch (type) {
    case "RAISE":
      return "INCOME_CHANGE";
    case "JOB_LOSS":
    case "CAREER_BREAK":
      return "JOB_BREAK";
    case "BUYING_HOME":
      return "NEW_EMI";
    case "MARRIAGE":
    case "MEDICAL_EMERGENCY":
    case "RELOCATING":
      return "EXPENSE_SHOCK";
    case "NEW_BABY":
      return "EXPENSE_SHOCK";
    default:
      return "LUMP_SUM";
  }
}

export async function GET() {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const prisma = getPrisma();
  const rows = await prisma.scenario.findMany({
    where: { userId: session.userId },
    orderBy: { updatedAt: "desc" },
    take: 30,
  });

  const scenarios = rows.map((row) => {
    const overrides = (row.overridesJson ?? {}) as {
      events?: unknown[];
      sliders?: Record<string, unknown>;
    };
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      events: overrides.events ?? [],
      sliders: overrides.sliders ?? {},
      result: row.resultJson,
      createdAt: row.createdAt.toISOString(),
    };
  });

  return NextResponse.json({ ok: true, scenarios });
}

export async function POST(request: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const json = await request.json();
    const parsed = createScenarioBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const prisma = getPrisma();
    const dbDraft = await loadOnboardingStateFromDatabase(session.userId);
    const effectiveDraft = dbDraft ?? parsed.data.onboardingDraft;
    if (!effectiveDraft) {
      return NextResponse.json(
        { error: "NO_ACTIVE_PLAN_FOUND" },
        { status: 400 }
      );
    }

    const basePlan = generatePlan(mapOnboardingToPlannerInput(effectiveDraft));
    const simulation = simulateExploration({
      basePlan,
      events: parsed.data.events,
      sliders: parsed.data.sliders,
    });

    const created = await prisma.$transaction(async (tx) => {
      const activePlan =
        (await tx.plan.findFirst({
          where: { userId: session.userId, isActive: true },
          orderBy: { createdAt: "desc" },
        })) ??
        (await tx.plan.create({
          data: {
            userId: session.userId,
            title: "Primary Goal Plan",
            isActive: true,
          },
        }));

      const scenario = await tx.scenario.create({
        data: {
          userId: session.userId,
          planId: activePlan.id,
          name: parsed.data.name,
          description: parsed.data.description,
          overridesJson: {
            events: parsed.data.events,
            sliders: parsed.data.sliders,
          } as unknown as Prisma.InputJsonValue,
          resultJson: {
            summaryDeltas: simulation.summaryDeltas,
            goalImpacts: simulation.goalImpacts,
            retirementImpact: simulation.retirementImpact,
          } as unknown as Prisma.InputJsonValue,
        },
      });

      if (parsed.data.events.length > 0) {
        await tx.lifeEvent.createMany({
          data: parsed.data.events.map((ev) => ({
            userId: session.userId,
            scenarioId: scenario.id,
            eventType: mapPresetToPrismaLifeEventType(ev.type),
            title: ev.title,
            eventMonth: 0,
            durationMonths: ev.durationMonths,
            deltaMonthlyInr:
              ev.monthlyExpenseDeltaInr ?? ev.monthlyIncomeDeltaInr ?? null,
            lumpSumInr: ev.oneTimeCostInr ?? null,
            metadataJson: ev as unknown as Prisma.InputJsonValue,
          })),
        });
      }

      return scenario;
    });

    await recordAuditEvent({
      userId: session.userId,
      action: "SCENARIO_SAVED",
      entityType: "Scenario",
      entityId: created.id,
      actorType: "USER",
      metadata: { eventCount: parsed.data.events.length },
    });

    return NextResponse.json({
      ok: true,
      scenario: {
        id: created.id,
        name: created.name,
        description: created.description,
        events: parsed.data.events,
        sliders: parsed.data.sliders,
        createdAt: created.createdAt.toISOString(),
      },
    });
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
