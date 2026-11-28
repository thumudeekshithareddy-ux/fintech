import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db/prisma";

const markReadSchema = z.object({
  id: z.string().min(1),
});

export async function GET() {
  try {
    const session = await getAuthenticatedSession();
    if (!session) {
      return NextResponse.json({
        ok: true,
        authenticated: false,
        notifications: [],
      });
    }

    const prisma = getPrisma();
    const notifications = await prisma.notification.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "desc" },
      take: 30,
    });

    return NextResponse.json({
      ok: true,
      authenticated: true,
      notifications,
    });
  } catch {
    return NextResponse.json({
      ok: true,
      authenticated: false,
      notifications: [],
    });
  }
}

export async function PATCH(request: Request) {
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
    const json = await request.json();
    const parsed = markReadSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "VALIDATION_FAILED" }, { status: 400 });
    }

    const prisma = getPrisma();
    await prisma.notification.updateMany({
      where: { id: parsed.data.id, userId: session.userId, readAt: null },
      data: { readAt: new Date() },
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
