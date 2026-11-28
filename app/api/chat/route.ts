import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/lib/generated/prisma/client";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db/prisma";
import {
  evaluateProactiveNudges,
  generatePlan,
  type PlannerProfileInput,
} from "@/lib/finance";
import { scrubPii } from "@/lib/ai/prompts/system";
import { runBuddyChatTurn } from "@/lib/ai/wrapper";
import { loadOnboardingStateFromDatabase } from "@/lib/onboarding/persistence";
import {
  mapOnboardingToPlannerInput,
  onboardingDataSchema,
} from "@/lib/onboarding/schema";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import {
  getRateLimitClientKey,
  sanitizePlainText,
} from "@/lib/security/sanitize";

const chatPostSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  locale: z.enum(["en", "hi", "te"]).default("en"),
  onboardingDraft: onboardingDataSchema.optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .max(20)
    .optional(),
});

const FALLBACK_PROFILE: PlannerProfileInput = {
  monthlyIncomeInr: 85_000,
  monthlyExpensesInr: 47_000,
  liquidAssetsInr: 150_000,
  goals: [
    {
      id: "goal-1",
      title: "Home Down Payment",
      targetTodayInr: 1_500_000,
      yearsToGoal: 6,
      priority: 1,
    },
  ],
};

export async function GET() {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({
      ok: true,
      authenticated: false,
      messages: [],
      nudges: [],
    });
  }

  const prisma = getPrisma();
  const [messages, draft, latestCheckIn, checkInStreak] = await Promise.all([
    prisma.chatMessage.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "asc" },
      take: 40,
    }),
    loadOnboardingStateFromDatabase(session.userId),
    prisma.checkIn.findFirst({
      where: { userId: session.userId },
      orderBy: { completedAt: "desc" },
    }),
    prisma.streak.findUnique({
      where: {
        userId_streakType: {
          userId: session.userId,
          streakType: "MONTHLY_CHECKIN",
        },
      },
    }),
  ]);

  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const nudges = draft
    ? evaluateProactiveNudges({
        plan: generatePlan(mapOnboardingToPlannerInput(draft)),
        currentMonthKey,
        lastCheckInMonthKey: latestCheckIn?.monthKey ?? null,
        actualMonthlySavingInr: latestCheckIn
          ? Number(latestCheckIn.actualSavingsInr)
          : undefined,
        checkInStreakCount: checkInStreak?.currentCount ?? 0,
      })
    : [];

  return NextResponse.json({
    ok: true,
    authenticated: true,
    messages: messages.map((m) => ({
      id: m.id,
      role: m.role === "USER" ? "user" : "assistant",
      content: m.contentRedacted,
      toolCalls: m.toolCallsJson ?? [],
      createdAt: m.createdAt.toISOString(),
    })),
    nudges,
  });
}

export async function POST(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "chat-post"), {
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
    const parsed = chatPostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_REQUEST", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const sanitizedUserMessage = sanitizePlainText(parsed.data.message, 1500);
    let session = null;
    try {
      session = await getAuthenticatedSession();
    } catch {
      session = null;
    }
    let profile: PlannerProfileInput = FALLBACK_PROFILE;

    if (session) {
      const dbDraft = await loadOnboardingStateFromDatabase(session.userId);
      if (dbDraft) {
        profile = mapOnboardingToPlannerInput(dbDraft);
      } else if (parsed.data.onboardingDraft) {
        profile = mapOnboardingToPlannerInput(parsed.data.onboardingDraft);
      }
    } else if (parsed.data.onboardingDraft) {
      profile = mapOnboardingToPlannerInput(parsed.data.onboardingDraft);
    }

    const basePlan = generatePlan(profile);
    const turn = await runBuddyChatTurn({
      userMessage: sanitizedUserMessage,
      history: parsed.data.history,
      locale: parsed.data.locale,
      toolContext: { profile, basePlan },
    });

    if (session) {
      const prisma = getPrisma();
      await prisma.chatMessage.createMany({
        data: [
          {
            userId: session.userId,
            role: "USER",
            locale: parsed.data.locale,
            contentRedacted: scrubPii(parsed.data.message),
          },
          {
            userId: session.userId,
            role: "ASSISTANT",
            locale: parsed.data.locale,
            contentRedacted: scrubPii(turn.text),
            toolCallsJson: turn.toolCalls as unknown as Prisma.InputJsonValue,
            toolResultsJson:
              turn.toolResults as unknown as Prisma.InputJsonValue,
            provider: turn.provider,
            model: turn.model,
          },
        ],
      });
    }

    return NextResponse.json({
      ok: true,
      reply: turn.text,
      provider: turn.provider,
      model: turn.model,
      toolCalls: turn.toolCalls,
      toolResults: turn.toolResults,
      pendingProposal: turn.pendingProposal ?? null,
      safetyBlockedCategory: turn.safetyBlockedCategory ?? null,
    });
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
