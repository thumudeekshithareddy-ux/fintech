import { NextResponse } from "next/server";
import { generatePlan } from "@/lib/finance";
import {
  mapOnboardingToPlannerInput,
  onboardingDataSchema,
} from "@/lib/onboarding/schema";

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = onboardingDataSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const plan = generatePlan(mapOnboardingToPlannerInput(parsed.data));
    return NextResponse.json({ ok: true, plan });
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
