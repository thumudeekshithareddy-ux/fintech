import { NextResponse } from "next/server";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { loadOnboardingStateFromDatabase } from "@/lib/onboarding/persistence";

export async function GET() {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const draft = await loadOnboardingStateFromDatabase(session.userId);
  return NextResponse.json({
    ok: true,
    draft,
  });
}
