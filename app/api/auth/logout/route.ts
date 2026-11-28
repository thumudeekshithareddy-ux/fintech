import { NextResponse } from "next/server";
import {
  getAuthenticatedSession,
  revokeCurrentSession,
} from "@/lib/auth/session";
import { recordAuditEvent } from "@/lib/consent";

export async function POST() {
  const session = await getAuthenticatedSession();
  await revokeCurrentSession();
  if (session) {
    await recordAuditEvent({
      userId: session.userId,
      action: "AUTH_LOGOUT",
      entityType: "Session",
      entityId: session.id,
      actorType: "USER",
    });
  }
  return NextResponse.json({ ok: true });
}
