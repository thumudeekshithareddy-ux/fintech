import { NextResponse } from "next/server";
import { getAuthenticatedSession } from "@/lib/auth/session";
import {
  CURRENT_PRIVACY_POLICY_VERSION,
  recordAuditEvent,
  recordConsentAndAudit,
} from "@/lib/consent";
import { decryptField } from "@/lib/db/crypto";
import { getPrisma } from "@/lib/db/prisma";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import { getRateLimitClientKey } from "@/lib/security/sanitize";

function safeDecrypt(
  payload: string | null | undefined,
  fallback: string
): string {
  if (!payload) return fallback;
  try {
    return decryptField(payload);
  } catch {
    return fallback;
  }
}

export async function GET(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "privacy-export"), {
    windowMs: 60 * 1000,
    maxRequests: 10,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "TOO_MANY_REQUESTS" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  let session = null;
  try {
    session = await getAuthenticatedSession();
  } catch {
    session = null;
  }

  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const prisma = getPrisma();
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      include: {
        profile: true,
        incomes: true,
        expenses: true,
        debts: true,
        assets: true,
        goals: true,
        plans: { include: { versions: true } },
        scenarios: true,
        lifeEvents: true,
        checkIns: true,
        healthScoreSnaps: true,
        streaks: true,
        chatMessages: true,
        actionProposals: true,
        consentLogs: true,
        auditLogs: true,
        notifications: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: "USER_NOT_FOUND" }, { status: 404 });
    }

    await recordConsentAndAudit({
      userId: session.userId,
      purpose: "DATA_EXPORT",
      scope: "full_user_data_json_export",
      granted: true,
      policyVersion: CURRENT_PRIVACY_POLICY_VERSION,
    });
    await recordAuditEvent({
      userId: session.userId,
      action: "PRIVACY_DATA_EXPORTED",
      entityType: "User",
      entityId: session.userId,
      actorType: "USER",
    });

    const exportBundle = {
      exportedAt: new Date().toISOString(),
      policyVersion: CURRENT_PRIVACY_POLICY_VERSION,
      account: {
        id: user.id,
        email: safeDecrypt(user.emailEncrypted, "[UNREADABLE]"),
        locale: user.locale,
        status: user.status,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
      },
      profile: user.profile
        ? {
            ...user.profile,
            displayName: safeDecrypt(user.profile.displayNameEncrypted, ""),
            displayNameEncrypted: undefined,
          }
        : null,
      incomes: user.incomes,
      expenses: user.expenses,
      debts: user.debts.map((d) => ({
        ...d,
        label: safeDecrypt(d.labelEncrypted, d.label),
        labelEncrypted: undefined,
      })),
      assets: user.assets,
      goals: user.goals.map((g) => ({
        ...g,
        title: safeDecrypt(g.titleEncrypted, g.title),
        titleEncrypted: undefined,
      })),
      plans: user.plans,
      scenarios: user.scenarios.map((s) => ({
        ...s,
        description: safeDecrypt(s.descriptionEncrypted, s.description ?? ""),
        descriptionEncrypted: undefined,
      })),
      lifeEvents: user.lifeEvents,
      checkIns: user.checkIns.map((c) => ({
        ...c,
        notes: safeDecrypt(c.notesEncrypted, ""),
        notesEncrypted: undefined,
      })),
      healthScoreSnapshots: user.healthScoreSnaps,
      streaks: user.streaks,
      chatMessages: user.chatMessages,
      actionProposals: user.actionProposals,
      consentLogs: user.consentLogs,
      auditLogs: user.auditLogs,
      notifications: user.notifications,
    };

    return new NextResponse(JSON.stringify(exportBundle, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="futurebuddy-data-export.json"',
        ...buildRateLimitHeaders(rl),
      },
    });
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
