import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  actionProposalInputSchema,
  buildActionProposal,
} from "@/lib/actions/proposals";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { recordAuditEvent } from "@/lib/consent";
import { getPrisma } from "@/lib/db/prisma";
import { loadOnboardingStateFromDatabase } from "@/lib/onboarding/persistence";
import { onboardingDataSchema } from "@/lib/onboarding/schema";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import { getRateLimitClientKey } from "@/lib/security/sanitize";

const proposeBodySchema = z.object({
  proposal: actionProposalInputSchema,
  locale: z.enum(["en", "hi", "te"]).default("en"),
  onboardingDraft: onboardingDataSchema.optional(),
});

export async function GET() {
  try {
    const session = await getAuthenticatedSession();
    if (!session) {
      return NextResponse.json({
        ok: true,
        authenticated: false,
        proposals: [],
      });
    }
    const prisma = getPrisma();
    const proposals = await prisma.actionProposal.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "desc" },
      take: 25,
    });
    return NextResponse.json({
      ok: true,
      authenticated: true,
      proposals,
    });
  } catch {
    return NextResponse.json({ ok: true, authenticated: false, proposals: [] });
  }
}

export async function POST(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "actions-propose"), {
    windowMs: 60 * 1000,
    maxRequests: 30,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "TOO_MANY_REQUESTS" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  try {
    const json = await request.json();
    const parsed = proposeBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    let session = null;
    try {
      session = await getAuthenticatedSession();
    } catch {
      session = null;
    }

    const dbDraft = session
      ? await loadOnboardingStateFromDatabase(session.userId)
      : null;
    const baseDraft = dbDraft ?? parsed.data.onboardingDraft;
    if (!baseDraft) {
      return NextResponse.json(
        { error: "NO_PLAN_TO_PROPOSE" },
        { status: 400 }
      );
    }

    let currentSavingTarget: number | undefined;
    let activeVersionId: string | null = null;
    if (session) {
      const prisma = getPrisma();
      const [profile, activePlan] = await Promise.all([
        prisma.profile.findUnique({
          where: { userId: session.userId },
          select: { monthlySavingTargetInr: true },
        }),
        prisma.plan.findFirst({
          where: { userId: session.userId, isActive: true },
          orderBy: { createdAt: "desc" },
          select: { activeVersionId: true },
        }),
      ]);
      if (
        profile?.monthlySavingTargetInr !== null &&
        profile?.monthlySavingTargetInr !== undefined
      ) {
        currentSavingTarget = Number(profile.monthlySavingTargetInr);
      }
      activeVersionId = activePlan?.activeVersionId ?? null;
    }

    const built = buildActionProposal({
      draft: baseDraft,
      payload: parsed.data.proposal,
      locale: parsed.data.locale,
      currentMonthlySavingTargetInr: currentSavingTarget,
    });

    const beforeSnapshot = {
      cashFlow: built.beforePlan.cashFlow,
      healthScore: built.beforePlan.healthScore.totalScore,
      totalRequiredBaseSipInr: built.beforePlan.totalRequiredBaseSipInr,
      goals: built.beforePlan.goals.map((g) => ({
        id: g.id,
        title: g.title,
        yearsToGoal: g.yearsToGoal,
        sipBase: g.requiredMonthlySipInr.base,
      })),
    };

    if (session) {
      const prisma = getPrisma();
      const created = await prisma.actionProposal.create({
        data: {
          userId: session.userId,
          actionType: built.actionType,
          status: "PENDING",
          title: built.title,
          whatSummary: built.whatSummary,
          whySummary: built.whySummary,
          impactJson: built.impact as unknown as Prisma.InputJsonValue,
          risksJson: built.risks as unknown as Prisma.InputJsonValue,
          payloadJson: built.payload as unknown as Prisma.InputJsonValue,
          requiresOtp: built.requiresOtp,
          beforeVersionId: activeVersionId,
          beforeSnapshotJson:
            beforeSnapshot as unknown as Prisma.InputJsonValue,
        },
      });

      await recordAuditEvent({
        userId: session.userId,
        action: "ACTION_PROPOSAL_CREATED",
        entityType: "ActionProposal",
        entityId: created.id,
        actorType: "USER",
        metadata: {
          actionType: built.actionType,
          requiresOtp: built.requiresOtp,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          proposalId: created.id,
          createdAt: created.createdAt.toISOString(),
          requiresOtp: built.requiresOtp,
          otpReason: built.otpReason,
          title: built.title,
          actionType: built.actionType,
          whatSummary: built.whatSummary,
          whySummary: built.whySummary,
          impact: built.impact,
          risks: built.risks,
          payload: built.payload,
          beforeSnapshot,
        },
        { headers: buildRateLimitHeaders(rl) }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        proposalId: `local-prop-${Date.now()}`,
        createdAt: new Date().toISOString(),
        requiresOtp: built.requiresOtp,
        otpReason: built.otpReason,
        title: built.title,
        actionType: built.actionType,
        whatSummary: built.whatSummary,
        whySummary: built.whySummary,
        impact: built.impact,
        risks: built.risks,
        payload: built.payload,
        beforeSnapshot,
      },
      { headers: buildRateLimitHeaders(rl) }
    );
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
