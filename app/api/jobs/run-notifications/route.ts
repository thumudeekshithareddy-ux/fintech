import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/lib/generated/prisma/client";
import { phraseScheduledNotification } from "@/lib/ai/notifications";
import { getDecryptedUserEmail } from "@/lib/auth/otp";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { hasActiveConsent, recordAuditEvent } from "@/lib/consent";
import { getPrisma } from "@/lib/db/prisma";
import { getEnv } from "@/lib/env";
import { evaluateScheduledNotifications, generatePlan } from "@/lib/finance";
import { createNotificationMailer } from "@/lib/notifications/mailer";
import { loadOnboardingStateFromDatabase } from "@/lib/onboarding/persistence";
import {
  mapOnboardingToPlannerInput,
  onboardingDataSchema,
} from "@/lib/onboarding/schema";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import { getRateLimitClientKey } from "@/lib/security/sanitize";

const runJobsBodySchema = z.object({
  locale: z.enum(["en", "hi", "te"]).default("en"),
  onboardingDraft: onboardingDataSchema.optional(),
  preferences: z
    .object({
      notifyMonthlyReview: z.boolean().default(true),
      notifyCheckInReminder: z.boolean().default(true),
      notifyOffTrackAlert: z.boolean().default(true),
      notifyTaxDeadline: z.boolean().default(true),
      notifyEmailChannel: z.boolean().default(true),
      notifyInAppChannel: z.boolean().default(true),
    })
    .optional(),
});

export async function POST(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "jobs-notif"), {
    windowMs: 60 * 1000,
    maxRequests: 15,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "TOO_MANY_REQUESTS" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  const isCronAuthorized =
    Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;

  let session = null;
  try {
    session = await getAuthenticatedSession();
  } catch {
    session = null;
  }

  const env = getEnv();
  if (env.NODE_ENV === "production" && !isCronAuthorized && !session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const json = await request.json().catch(() => ({}));
    const parsed = runJobsBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "VALIDATION_FAILED" }, { status: 400 });
    }

    const mailer = createNotificationMailer();

    // Authenticated DB run for current user
    if (session) {
      const prisma = getPrisma();
      const [draft, profile, latestCheckIn, emailConsentGranted, userEmail] =
        await Promise.all([
          loadOnboardingStateFromDatabase(session.userId),
          prisma.profile.findUnique({ where: { userId: session.userId } }),
          prisma.checkIn.findFirst({
            where: { userId: session.userId },
            orderBy: { completedAt: "desc" },
          }),
          hasActiveConsent(session.userId, "NOTIFICATIONS_EMAIL"),
          getDecryptedUserEmail(session.userId),
        ]);

      const effectiveDraft = draft ?? parsed.data.onboardingDraft;
      if (!effectiveDraft) {
        return NextResponse.json({
          ok: true,
          deliveredCount: 0,
          notifications: [],
        });
      }

      const plan = generatePlan(mapOnboardingToPlannerInput(effectiveDraft));
      const prefs = parsed.data.preferences ?? {
        notifyMonthlyReview: profile?.notifyMonthlyReview ?? true,
        notifyCheckInReminder: profile?.notifyCheckInReminder ?? true,
        notifyOffTrackAlert: profile?.notifyOffTrackAlert ?? true,
        notifyTaxDeadline: profile?.notifyTaxDeadline ?? true,
        notifyEmailChannel: profile?.notifyEmailChannel ?? true,
        notifyInAppChannel: profile?.notifyInAppChannel ?? true,
      };

      const specs = evaluateScheduledNotifications({
        plan,
        lastCheckInMonthKey: latestCheckIn?.monthKey ?? null,
        actualMonthlySavingInr: latestCheckIn
          ? Number(latestCheckIn.actualSavingsInr)
          : undefined,
        preferences: prefs,
      });

      const createdRecords = [];
      for (const spec of specs) {
        const phrased = await phraseScheduledNotification({
          spec,
          locale: parsed.data.locale,
        });

        if (prefs.notifyInAppChannel) {
          const row = await prisma.notification.create({
            data: {
              userId: session.userId,
              type: spec.type,
              channel: "IN_APP",
              titleKey: spec.titleKey,
              bodyParamsJson: {
                headline: phrased.headline,
                message: phrased.message,
                facts: spec.facts,
                phrasedBy: phrased.phrasedBy,
              } as unknown as Prisma.InputJsonValue,
              sentAt: new Date(),
            },
          });
          createdRecords.push(row);
        }

        if (prefs.notifyEmailChannel && emailConsentGranted && userEmail) {
          await mailer.sendEmail({
            toEmail: userEmail,
            subject: `FutureBuddy: ${phrased.headline}`,
            bodyText: phrased.message,
            locale: parsed.data.locale,
            jobType: spec.type,
          });
          await prisma.notification.create({
            data: {
              userId: session.userId,
              type: spec.type,
              channel: "EMAIL",
              titleKey: spec.titleKey,
              bodyParamsJson: {
                headline: phrased.headline,
                message: phrased.message,
                phrasedBy: phrased.phrasedBy,
              } as unknown as Prisma.InputJsonValue,
              sentAt: new Date(),
            },
          });
        }
      }

      await recordAuditEvent({
        userId: session.userId,
        action: "SCHEDULED_NOTIFICATIONS_RUN",
        entityType: "Notification",
        actorType: isCronAuthorized ? "SYSTEM" : "USER",
        metadata: { triggeredCount: specs.length },
      });

      return NextResponse.json(
        {
          ok: true,
          deliveredCount: createdRecords.length,
          notifications: createdRecords,
        },
        { headers: buildRateLimitHeaders(rl) }
      );
    }

    // Stateless preview run (when DB/session is absent in local demo mode)
    const fallbackDraft = parsed.data.onboardingDraft;
    if (!fallbackDraft) {
      return NextResponse.json({
        ok: true,
        deliveredCount: 0,
        notifications: [],
      });
    }

    const plan = generatePlan(mapOnboardingToPlannerInput(fallbackDraft));
    const specs = evaluateScheduledNotifications({
      plan,
      preferences: parsed.data.preferences,
    });

    const previewNotifications = [];
    for (const spec of specs) {
      const phrased = await phraseScheduledNotification({
        spec,
        locale: parsed.data.locale,
      });
      previewNotifications.push({
        id: spec.id,
        type: spec.type,
        channel: parsed.data.preferences?.notifyEmailChannel
          ? "IN_APP+EMAIL_PREVIEW"
          : "IN_APP",
        titleKey: spec.titleKey,
        bodyParamsJson: {
          headline: phrased.headline,
          message: phrased.message,
        },
        createdAt: new Date().toISOString(),
      });
    }

    return NextResponse.json(
      {
        ok: true,
        deliveredCount: previewNotifications.length,
        notifications: previewNotifications,
      },
      { headers: buildRateLimitHeaders(rl) }
    );
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
