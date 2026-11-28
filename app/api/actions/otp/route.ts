import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import {
  emailSchema,
  generateOtpCode,
  getDecryptedUserEmail,
  requestEmailOtp,
} from "@/lib/auth/otp";
import { getAuthenticatedSession } from "@/lib/auth/session";
import { hashLookupValue, hashSecretToken } from "@/lib/db/crypto";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import { getRateLimitClientKey } from "@/lib/security/sanitize";

const stepUpOtpRequestSchema = z.object({
  email: emailSchema.optional(),
  locale: z.enum(["en", "hi", "te"]).default("en"),
  purpose: z
    .enum(["ACTION_APPROVAL", "DELETE_DATA"])
    .default("ACTION_APPROVAL"),
});

function createStatelessOtpToken(
  email: string,
  code: string
): {
  token: string;
  expiresAt: Date;
} {
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const payload = JSON.stringify({
    eh: hashLookupValue(email.trim().toLowerCase()),
    ch: hashSecretToken(code),
    exp: expiresAt.getTime(),
  });
  const encoded = Buffer.from(payload, "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getEnv().SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  return { token: `${encoded}.${sig}`, expiresAt };
}

export function verifyStatelessOtpToken(params: {
  token: string;
  email?: string;
  code: string;
}): boolean {
  const dot = params.token.lastIndexOf(".");
  if (dot <= 0) return false;
  const encoded = params.token.slice(0, dot);
  const sig = params.token.slice(dot + 1);
  const expectedSig = crypto
    .createHmac("sha256", getEnv().SESSION_SECRET)
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as { eh?: string; ch?: string; exp?: number };
    if (!parsed.exp || Date.now() > parsed.exp || !parsed.ch) return false;

    if (params.email) {
      const eh = hashLookupValue(params.email.trim().toLowerCase());
      if (parsed.eh !== eh) return false;
    }

    const actualHash = hashSecretToken(params.code.trim());
    const aBuf = Buffer.from(actualHash, "hex");
    const bBuf = Buffer.from(parsed.ch, "hex");
    if (aBuf.length !== bBuf.length) return false;
    return crypto.timingSafeEqual(aBuf, bBuf);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "action-otp"), {
    windowMs: 10 * 60 * 1000,
    maxRequests: 10,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "TOO_MANY_REQUESTS" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  try {
    const json = await request.json();
    const parsed = stepUpOtpRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    let targetEmail = parsed.data.email?.toLowerCase();
    try {
      const session = await getAuthenticatedSession();
      if (session) {
        targetEmail =
          (await getDecryptedUserEmail(session.userId)) ?? targetEmail;
      }
    } catch {
      // Allow stateless local preview OTP when DB is not reachable
    }

    if (!targetEmail) {
      return NextResponse.json(
        { error: "EMAIL_REQUIRED_FOR_OTP" },
        { status: 400 }
      );
    }

    try {
      const result = await requestEmailOtp({
        email: targetEmail,
        locale: parsed.data.locale,
      });
      return NextResponse.json(
        {
          ok: true,
          mode: "database",
          challengeId: result.challengeId,
          expiresAt: result.expiresAt.toISOString(),
          ...(result.devOtpPreview
            ? { devOtpPreview: result.devOtpPreview }
            : {}),
        },
        { headers: buildRateLimitHeaders(rl) }
      );
    } catch (err) {
      if (err instanceof Error && err.message === "TOO_MANY_OTP_REQUESTS") {
        return NextResponse.json(
          { error: "TOO_MANY_OTP_REQUESTS" },
          { status: 429 }
        );
      }

      const env = getEnv();
      if (env.NODE_ENV === "production") {
        return NextResponse.json(
          { error: "OTP_DELIVERY_UNAVAILABLE" },
          { status: 503 }
        );
      }

      const code = generateOtpCode();
      const { token, expiresAt } = createStatelessOtpToken(targetEmail, code);
      return NextResponse.json(
        {
          ok: true,
          mode: "preview",
          otpToken: token,
          expiresAt: expiresAt.toISOString(),
          devOtpPreview: code,
        },
        { headers: buildRateLimitHeaders(rl) }
      );
    }
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
