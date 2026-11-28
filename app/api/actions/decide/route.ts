import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  actionProposalInputSchema,
  buildActionProposal,
} from "@/lib/actions/proposals";
import {
  emailSchema,
  getDecryptedUserEmail,
  otpCodeSchema,
  verifyStepUpOtp,
} from "@/lib/auth/otp";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { recordAuditEvent } from "@/lib/consent";
import { getPrisma } from "@/lib/db/prisma";
import {
  loadOnboardingStateFromDatabase,
  saveOnboardingToDatabase,
} from "@/lib/onboarding/persistence";
import { onboardingDataSchema } from "@/lib/onboarding/schema";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import { getRateLimitClientKey } from "@/lib/security/sanitize";
import { verifyStatelessOtpToken } from "../otp/route";

const decideBodySchema = z.object({
  proposalId: z.string().min(1),
  decision: z.enum(["APPROVED", "REJECTED"]),
  confirmed: z.boolean().optional(),
  locale: z.enum(["en", "hi", "te"]).default("en"),
  proposal: actionProposalInputSchema,
  onboardingDraft: onboardingDataSchema.optional(),
  otpCode: otpCodeSchema.optional(),
  otpEmail: emailSchema.optional(),
  otpToken: z.string().optional(),
});

export async function POST(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "actions-decide"), {
    windowMs: 60 * 1000,
    maxRequests: 20,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "TOO_MANY_REQUESTS" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  try {
    const json = await request.json();
    const parsed = decideBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { decision, proposalId, locale, proposal } = parsed.data;
    if (decision === "APPROVED" && parsed.data.confirmed !== true) {
      return NextResponse.json(
        { error: "EXPLICIT_CONFIRMATION_REQUIRED" },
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
      return NextResponse.json({ error: "NO_PLAN_TO_UPDATE" }, { status: 400 });
    }

    const built = buildActionProposal({
      draft: baseDraft,
      payload: proposal,
      locale,
    });

    const decidedAt = new Date();

    if (decision === "REJECTED") {
      if (session) {
        const prisma = getPrisma();
        const existing = await prisma.actionProposal.findFirst({
          where: { id: proposalId, userId: session.userId },
        });
        if (existing) {
          await prisma.actionProposal.update({
            where: { id: existing.id },
            data: { status: "REJECTED", decidedAt },
          });
        }
        await recordAuditEvent({
          userId: session.userId,
          action: "ACTION_PROPOSAL_REJECTED",
          entityType: "ActionProposal",
          entityId: proposalId,
          actorType: "USER",
          metadata: {
            actionType: built.actionType,
            decidedAt: decidedAt.toISOString(),
          },
        });
      }

      return NextResponse.json(
        {
          ok: true,
          status: "REJECTED",
          proposalId,
          decidedAt: decidedAt.toISOString(),
        },
        { headers: buildRateLimitHeaders(rl) }
      );
    }

    // APPROVED path: verify OTP if sensitive change
    let otpVerifiedAt: Date | null = null;
    if (built.requiresOtp) {
      if (!parsed.data.otpCode) {
        return NextResponse.json(
          { error: "OTP_REQUIRED_FOR_SENSITIVE_ACTION" },
          { status: 400 }
        );
      }

      if (parsed.data.otpToken) {
        const valid = verifyStatelessOtpToken({
          token: parsed.data.otpToken,
          email: parsed.data.otpEmail,
          code: parsed.data.otpCode,
        });
        if (!valid) {
          return NextResponse.json(
            { error: "OTP_INVALID_OR_EXPIRED" },
            { status: 400 }
          );
        }
        otpVerifiedAt = new Date();
      } else {
        const targetEmail = session
          ? ((await getDecryptedUserEmail(session.userId)) ??
            parsed.data.otpEmail)
          : parsed.data.otpEmail;

        if (!targetEmail) {
          return NextResponse.json(
            { error: "EMAIL_REQUIRED_FOR_OTP_VERIFICATION" },
            { status: 400 }
          );
        }
        try {
          const verified = await verifyStepUpOtp({
            email: targetEmail,
            code: parsed.data.otpCode,
            userId: session?.userId,
          });
          otpVerifiedAt = verified.verifiedAt;
        } catch (err) {
          const code = err instanceof Error ? err.message : "OTP_INVALID";
          return NextResponse.json({ error: code }, { status: 400 });
        }
      }
    }

    const afterSnapshot = {
      cashFlow: built.afterPlan.cashFlow,
      healthScore: built.afterPlan.healthScore.totalScore,
      totalRequiredBaseSipInr: built.afterPlan.totalRequiredBaseSipInr,
      goals: built.afterPlan.goals.map((g) => ({
        id: g.id,
        title: g.title,
        yearsToGoal: g.yearsToGoal,
        sipBase: g.requiredMonthlySipInr.base,
      })),
    };

    if (session) {
      const prisma = getPrisma();
      const prevPlan = await prisma.plan.findFirst({
        where: { userId: session.userId, isActive: true },
        orderBy: { createdAt: "desc" },
        select: { activeVersionId: true },
      });

      const saved = await saveOnboardingToDatabase({
        userId: session.userId,
        draft: built.updatedDraft,
        completePlan: true,
      });

      if (built.newMonthlySavingTargetInr !== undefined) {
        await prisma.profile.update({
          where: { userId: session.userId },
          data: { monthlySavingTargetInr: built.newMonthlySavingTargetInr },
        });
      }

      const nextPlan = await prisma.plan.findFirst({
        where: { userId: session.userId, isActive: true },
        orderBy: { createdAt: "desc" },
        select: { activeVersionId: true },
      });

      const existing = await prisma.actionProposal.findFirst({
        where: { id: proposalId, userId: session.userId },
      });

      if (existing) {
        await prisma.actionProposal.update({
          where: { id: existing.id },
          data: {
            status: "APPROVED",
            otpVerifiedAt,
            beforeVersionId:
              existing.beforeVersionId ?? prevPlan?.activeVersionId,
            afterVersionId: nextPlan?.activeVersionId ?? null,
            afterSnapshotJson:
              afterSnapshot as unknown as Prisma.InputJsonValue,
            decidedAt,
          },
        });
      } else {
        await prisma.actionProposal.create({
          data: {
            userId: session.userId,
            actionType: built.actionType,
            status: "APPROVED",
            title: built.title,
            whatSummary: built.whatSummary,
            whySummary: built.whySummary,
            impactJson: built.impact as unknown as Prisma.InputJsonValue,
            risksJson: built.risks as unknown as Prisma.InputJsonValue,
            payloadJson: built.payload as unknown as Prisma.InputJsonValue,
            requiresOtp: built.requiresOtp,
            otpVerifiedAt,
            beforeVersionId: prevPlan?.activeVersionId ?? null,
            afterVersionId: nextPlan?.activeVersionId ?? null,
            afterSnapshotJson:
              afterSnapshot as unknown as Prisma.InputJsonValue,
            decidedAt,
          },
        });
      }

      await recordAuditEvent({
        userId: session.userId,
        action: "ACTION_PROPOSAL_APPROVED",
        entityType: "ActionProposal",
        entityId: proposalId,
        actorType: "USER",
        metadata: {
          actionType: built.actionType,
          requiresOtp: built.requiresOtp,
          otpVerifiedAt: otpVerifiedAt?.toISOString() ?? null,
          beforeVersionId: prevPlan?.activeVersionId ?? null,
          afterVersionId: nextPlan?.activeVersionId ?? null,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          status: "APPROVED",
          proposalId,
          decidedAt: decidedAt.toISOString(),
          otpVerifiedAt: otpVerifiedAt?.toISOString() ?? null,
          beforeVersionId: prevPlan?.activeVersionId ?? null,
          afterVersionId: nextPlan?.activeVersionId ?? null,
          updatedDraft: built.updatedDraft,
          plan: saved.plan,
          newMonthlySavingTargetInr: built.newMonthlySavingTargetInr,
          afterSnapshot,
        },
        { headers: buildRateLimitHeaders(rl) }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        status: "APPROVED",
        proposalId,
        decidedAt: decidedAt.toISOString(),
        otpVerifiedAt: otpVerifiedAt?.toISOString() ?? null,
        updatedDraft: built.updatedDraft,
        plan: built.afterPlan,
        newMonthlySavingTargetInr: built.newMonthlySavingTargetInr,
        afterSnapshot,
      },
      { headers: buildRateLimitHeaders(rl) }
    );
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
