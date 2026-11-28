import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedSession } from "@/lib/auth/session";
import {
  CURRENT_PRIVACY_POLICY_VERSION,
  recordAuditEvent,
  recordConsentAndAudit,
} from "@/lib/consent";
import { getPrisma } from "@/lib/db/prisma";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import {
  getRateLimitClientKey,
  sanitizePlainText,
} from "@/lib/security/sanitize";

const consentPurposeSchema = z.enum([
  "PLANNING_DATA_PROCESSING",
  "PRIVACY_TERMS",
  "NOTIFICATIONS_EMAIL",
  "PHASE2_PARTNER_HANDOFF",
]);

const settingsPostSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("consent"),
    purpose: consentPurposeSchema,
    scope: z.string().min(1).max(120),
    granted: z.boolean(),
  }),
  z.object({
    type: z.literal("notifications"),
    notifyMonthlyReview: z.boolean(),
    notifyCheckInReminder: z.boolean(),
    notifyOffTrackAlert: z.boolean(),
    notifyTaxDeadline: z.boolean(),
    notifyEmailChannel: z.boolean(),
    notifyInAppChannel: z.boolean(),
  }),
]);

export async function GET() {
  try {
    const session = await getAuthenticatedSession();
    if (!session) {
      return NextResponse.json({
        ok: true,
        authenticated: false,
        consents: [],
        auditLogs: [],
        actionProposals: [],
        preferences: {
          notifyMonthlyReview: true,
          notifyCheckInReminder: true,
          notifyOffTrackAlert: true,
          notifyTaxDeadline: true,
          notifyEmailChannel: true,
          notifyInAppChannel: true,
        },
      });
    }

    const prisma = getPrisma();
    const [consents, auditLogs, actionProposals, profile] = await Promise.all([
      prisma.consentLog.findMany({
        where: { userId: session.userId },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.auditLog.findMany({
        where: { userId: session.userId },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      prisma.actionProposal.findMany({
        where: { userId: session.userId },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.profile.findUnique({
        where: { userId: session.userId },
        select: {
          notifyMonthlyReview: true,
          notifyCheckInReminder: true,
          notifyOffTrackAlert: true,
          notifyTaxDeadline: true,
          notifyEmailChannel: true,
          notifyInAppChannel: true,
        },
      }),
    ]);

    return NextResponse.json({
      ok: true,
      authenticated: true,
      consents,
      auditLogs,
      actionProposals,
      preferences: profile ?? {
        notifyMonthlyReview: true,
        notifyCheckInReminder: true,
        notifyOffTrackAlert: true,
        notifyTaxDeadline: true,
        notifyEmailChannel: true,
        notifyInAppChannel: true,
      },
    });
  } catch {
    return NextResponse.json({
      ok: true,
      authenticated: false,
      consents: [],
      auditLogs: [],
      actionProposals: [],
    });
  }
}

export async function POST(request: Request) {
  const rl = checkRateLimit(
    getRateLimitClientKey(request, "privacy-settings"),
    {
      windowMs: 60 * 1000,
      maxRequests: 30,
    }
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "TOO_MANY_REQUESTS" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  try {
    const json = await request.json();
    const parsed = settingsPostSchema.safeParse(json);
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

    if (!session) {
      return NextResponse.json(
        { ok: true, authenticated: false },
        { headers: buildRateLimitHeaders(rl) }
      );
    }

    if (parsed.data.type === "consent") {
      const result = await recordConsentAndAudit({
        userId: session.userId,
        purpose: parsed.data.purpose,
        scope: sanitizePlainText(parsed.data.scope, 120),
        granted: parsed.data.granted,
        policyVersion: CURRENT_PRIVACY_POLICY_VERSION,
      });

      if (parsed.data.purpose === "NOTIFICATIONS_EMAIL") {
        const prisma = getPrisma();
        await prisma.profile.upsert({
          where: { userId: session.userId },
          create: {
            userId: session.userId,
            notifyEmailChannel: parsed.data.granted,
          },
          update: {
            notifyEmailChannel: parsed.data.granted,
          },
        });
      }

      return NextResponse.json(
        { ok: true, authenticated: true, consent: result.consent },
        { headers: buildRateLimitHeaders(rl) }
      );
    }

    const prisma = getPrisma();
    const updated = await prisma.profile.upsert({
      where: { userId: session.userId },
      create: {
        userId: session.userId,
        notifyMonthlyReview: parsed.data.notifyMonthlyReview,
        notifyCheckInReminder: parsed.data.notifyCheckInReminder,
        notifyOffTrackAlert: parsed.data.notifyOffTrackAlert,
        notifyTaxDeadline: parsed.data.notifyTaxDeadline,
        notifyEmailChannel: parsed.data.notifyEmailChannel,
        notifyInAppChannel: parsed.data.notifyInAppChannel,
      },
      update: {
        notifyMonthlyReview: parsed.data.notifyMonthlyReview,
        notifyCheckInReminder: parsed.data.notifyCheckInReminder,
        notifyOffTrackAlert: parsed.data.notifyOffTrackAlert,
        notifyTaxDeadline: parsed.data.notifyTaxDeadline,
        notifyEmailChannel: parsed.data.notifyEmailChannel,
        notifyInAppChannel: parsed.data.notifyInAppChannel,
      },
    });

    await recordAuditEvent({
      userId: session.userId,
      action: "NOTIFICATION_PREFERENCES_UPDATED",
      entityType: "Profile",
      entityId: updated.id,
      actorType: "USER",
      metadata: {
        notifyEmailChannel: parsed.data.notifyEmailChannel,
        notifyInAppChannel: parsed.data.notifyInAppChannel,
      },
    });

    return NextResponse.json(
      { ok: true, authenticated: true, preferences: updated },
      { headers: buildRateLimitHeaders(rl) }
    );
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
