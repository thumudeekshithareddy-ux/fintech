import { NextResponse } from "next/server";
import { z } from "zod";
import { emailSchema, requestEmailOtp } from "@/lib/auth/otp";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import { getRateLimitClientKey } from "@/lib/security/sanitize";

const requestOtpBodySchema = z.object({
  email: emailSchema,
  locale: z.enum(["en", "hi", "te"]).optional(),
});

export async function POST(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "auth-req-otp"), {
    windowMs: 15 * 60 * 1000,
    maxRequests: 10,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "TOO_MANY_OTP_REQUESTS" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }
  try {
    const json = await request.json();
    const parsed = requestOtpBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_REQUEST", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await requestEmailOtp({
      email: parsed.data.email,
      locale: parsed.data.locale,
    });

    return NextResponse.json({
      ok: true,
      challengeId: result.challengeId,
      expiresAt: result.expiresAt.toISOString(),
      ...(result.devOtpPreview ? { devOtpPreview: result.devOtpPreview } : {}),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "TOO_MANY_OTP_REQUESTS") {
      return NextResponse.json(
        { error: "TOO_MANY_OTP_REQUESTS" },
        { status: 429 }
      );
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
