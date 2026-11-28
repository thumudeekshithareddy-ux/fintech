import { NextResponse } from "next/server";
import { z } from "zod";
import { emailSchema, otpCodeSchema, verifyEmailOtp } from "@/lib/auth/otp";
import { setSessionCookie } from "@/lib/auth/session";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import { getRateLimitClientKey } from "@/lib/security/sanitize";

const verifyOtpBodySchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
  locale: z.enum(["en", "hi", "te"]).optional(),
  consentAccepted: z.boolean().optional(),
});

export async function POST(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "auth-verify-otp"), {
    windowMs: 15 * 60 * 1000,
    maxRequests: 15,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "OTP_MAX_ATTEMPTS_EXCEEDED" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }
  try {
    const json = await request.json();
    const parsed = verifyOtpBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_REQUEST", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await verifyEmailOtp({
      email: parsed.data.email,
      code: parsed.data.code,
      locale: parsed.data.locale,
      consentAccepted: parsed.data.consentAccepted,
    });

    await setSessionCookie(result.cookieValue, result.expiresAt);

    return NextResponse.json({
      ok: true,
      user: result.user,
      isNewUser: result.isNewUser,
    });
  } catch (error) {
    if (error instanceof Error) {
      const statusMap: Record<string, number> = {
        OTP_EXPIRED_OR_NOT_FOUND: 400,
        OTP_MAX_ATTEMPTS_EXCEEDED: 429,
        OTP_INVALID: 401,
        CONSENT_REQUIRED_FOR_SIGNUP: 400,
        ACCOUNT_INACTIVE: 403,
      };
      const status = statusMap[error.message];
      if (status) {
        return NextResponse.json({ error: error.message }, { status });
      }
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
