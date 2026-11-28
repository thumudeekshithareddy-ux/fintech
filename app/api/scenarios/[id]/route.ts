import { NextResponse } from "next/server";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { recordAuditEvent } from "@/lib/consent";
import { getPrisma } from "@/lib/db/prisma";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const prisma = getPrisma();

  const existing = await prisma.scenario.findFirst({
    where: { id, userId: session.userId },
    select: { id: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  await prisma.$transaction(async (tx) => {
    await tx.lifeEvent.deleteMany({
      where: { scenarioId: existing.id, userId: session.userId },
    });
    await tx.scenario.delete({
      where: { id: existing.id },
    });
  });

  await recordAuditEvent({
    userId: session.userId,
    action: "SCENARIO_DELETED",
    entityType: "Scenario",
    entityId: existing.id,
    actorType: "USER",
  });

  return NextResponse.json({ ok: true });
}
