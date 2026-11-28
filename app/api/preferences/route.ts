import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { recordAuditEvent } from "@/lib/consent";
import { getPrisma } from "@/lib/db/prisma";

const prefSchema = z.object({
  gamificationEnabled: z.boolean(),
});

export async function GET() {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({
      ok: true,
      authenticated: false,
      gamificationEnabled: true,
    });
  }

  const prisma = getPrisma();
  const profile = await prisma.profile.findUnique({
    where: { userId: session.userId },
    select: { gamificationEnabled: true },
  });

  return NextResponse.json({
    ok: true,
    authenticated: true,
    gamificationEnabled: profile?.gamificationEnabled ?? true,
  });
}

export async function POST(request: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const json = await request.json();
    const parsed = prefSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "INVALID_REQUEST" }, { status: 400 });
    }

    const prisma = getPrisma();
    await prisma.profile.upsert({
      where: { userId: session.userId },
      create: {
        userId: session.userId,
        gamificationEnabled: parsed.data.gamificationEnabled,
      },
      update: {
        gamificationEnabled: parsed.data.gamificationEnabled,
      },
    });

    await recordAuditEvent({
      userId: session.userId,
      action: "PREFERENCES_UPDATED",
      entityType: "Profile",
      actorType: "USER",
      metadata: {
        gamificationEnabled: parsed.data.gamificationEnabled,
      },
    });

    return NextResponse.json({
      ok: true,
      gamificationEnabled: parsed.data.gamificationEnabled,
    });
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
