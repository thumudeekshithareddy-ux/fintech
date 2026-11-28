import { NextResponse } from "next/server";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { saveOnboardingToDatabase } from "@/lib/onboarding/persistence";
import { onboardingDataSchema } from "@/lib/onboarding/schema";

export async function POST(request: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const json = await request.json();
    const parsed = onboardingDataSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await saveOnboardingToDatabase({
      userId: session.userId,
      draft: parsed.data,
      completePlan: false,
    });

    return NextResponse.json(result);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "CONSENT_REQUIRED_BEFORE_STORAGE"
    ) {
      return NextResponse.json(
        { error: "CONSENT_REQUIRED_BEFORE_STORAGE" },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
