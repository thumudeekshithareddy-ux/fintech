import { NextResponse } from "next/server";
import { z } from "zod";
import {
  emailSchema,
  getDecryptedUserEmail,
  otpCodeSchema,
  verifyStepUpOtp,
} from "@/lib/auth/otp";
import {
  clearSessionCookie,
  getAuthenticatedSession,
} from "@/lib/auth/session";
import {
  CURRENT_PRIVACY_POLICY_VERSION,
  recordAuditEvent,
  recordConsentAndAudit,
} from "@/lib/consent";
import { getPrisma } from "@/lib/db/prisma";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import { getRateLimitClientKey } from "@/lib/security/sanitize";
import { verifyStatelessOtpToken } from "../../actions/otp/route";

const deleteBodySchema = z.object({
  confirmPhrase: z.literal("DELETE MY DATA"),
  otpCode: otpCodeSchema,
  otpEmail: emailSchema.optional(),
  otpToken: z.string().optional(),
});

export async function POST(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "privacy-delete"), {
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "TOO_MANY_REQUESTS" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  try {
    const json = await request.json();
    const parsed = deleteBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    let session = null;
    try {
      session = await getAuthenticatedSession();
    } catch {
      session = null;
    }

    if (parsed.data.otpToken) {
      const ok = verifyStatelessOtpToken({
        token: parsed.data.otpToken,
        email: parsed.data.otpEmail,
        code: parsed.data.otpCode,
      });
      if (!ok) {
        return NextResponse.json(
          { error: "OTP_INVALID_OR_EXPIRED" },
          { status: 400 }
        );
      }
    } else {
      const email = session
        ? ((await getDecryptedUserEmail(session.userId)) ??
          parsed.data.otpEmail)
        : parsed.data.otpEmail;

      if (!email) {
        return NextResponse.json(
          { error: "EMAIL_REQUIRED_FOR_DELETION_OTP" },
          { status: 400 }
        );
      }

      try {
        await verifyStepUpOtp({
          email,
          code: parsed.data.otpCode,
          userId: session?.userId,
        });
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "OTP_INVALID" },
          { status: 400 }
        );
      }
    }

    if (session) {
      const prisma = getPrisma();
      await recordConsentAndAudit({
        userId: session.userId,
        purpose: "DATA_DELETION",
        scope: "permanent_account_and_financial_data_deletion",
        granted: true,
        policyVersion: CURRENT_PRIVACY_POLICY_VERSION,
      });

      // Keep anonymized audit record without PII or foreign key to User before cascade delete
      await recordAuditEvent({
        action: "PRIVACY_ACCOUNT_DELETED",
        entityType: "User",
        actorType: "USER",
        metadata: { deletedAt: new Date().toISOString() },
      });

      await prisma.user.delete({
        where: { id: session.userId },
      });

      await clearSessionCookie();
    }

    return NextResponse.json(
      {
        ok: true,
        deleted: true,
        deletedAt: new Date().toISOString(),
      },
      { headers: buildRateLimitHeaders(rl) }
    );
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
