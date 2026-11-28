import crypto from "node:crypto";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import {
  decryptField,
  encryptField,
  hashLookupValue,
  hashSecretToken,
} from "@/lib/db/crypto";
import { getPrisma } from "@/lib/db/prisma";
import {
  CURRENT_PRIVACY_POLICY_VERSION,
  recordAuditEvent,
  recordConsentAndAudit,
} from "@/lib/consent";
import { createUserSession } from "@/lib/auth/session";
import type { SupportedLocale } from "@/lib/format/inr";

const OTP_EXPIRY_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RATE_LIMIT_WINDOW_MINUTES = 15;
const OTP_RATE_LIMIT_MAX_REQUESTS = 5;

export const emailSchema = z.string().trim().email().max(254);
export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/);

export function generateOtpCode(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function verifyOtpHash(
  code: string,
  expectedHash: string,
  pepper?: string
): boolean {
  if (!otpCodeSchema.safeParse(code).success) {
    return false;
  }
  const actualHash = hashSecretToken(code, pepper);
  const actualBuf = Buffer.from(actualHash, "hex");
  const expectedBuf = Buffer.from(expectedHash, "hex");
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export interface OtpMailer {
  sendOtp(params: {
    toEmail: string;
    code: string;
    locale: SupportedLocale;
  }): Promise<void>;
}

const defaultDevMailer: OtpMailer = {
  async sendOtp() {
    // Intentionally silent in logs: never log raw email PII or OTP codes in shared logs.
  },
};

export async function requestEmailOtp(params: {
  email: string;
  locale?: SupportedLocale;
  mailer?: OtpMailer;
}) {
  const email = emailSchema.parse(params.email).toLowerCase();
  const locale = params.locale ?? "en";
  const emailHash = hashLookupValue(email);
  const prisma = getPrisma();

  const windowStart = new Date(
    Date.now() - OTP_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000
  );
  const recentCount = await prisma.otpChallenge.count({
    where: {
      emailHash,
      createdAt: { gte: windowStart },
    },
  });

  if (recentCount >= OTP_RATE_LIMIT_MAX_REQUESTS) {
    throw new Error("TOO_MANY_OTP_REQUESTS");
  }

  const code = generateOtpCode();
  const codeHash = hashSecretToken(code);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  const challenge = await prisma.$transaction(async (tx) => {
    await tx.otpChallenge.updateMany({
      where: { emailHash, consumedAt: null },
      data: { consumedAt: new Date() },
    });

    return tx.otpChallenge.create({
      data: {
        emailHash,
        codeHash,
        maxAttempts: OTP_MAX_ATTEMPTS,
        expiresAt,
      },
    });
  });

  const mailer = params.mailer ?? defaultDevMailer;
  await mailer.sendOtp({ toEmail: email, code, locale });

  await recordAuditEvent({
    action: "AUTH_OTP_REQUESTED",
    entityType: "OtpChallenge",
    entityId: challenge.id,
    actorType: "SYSTEM",
    metadata: { locale, expiresAt: expiresAt.toISOString() },
  });

  const env = getEnv();
  return {
    challengeId: challenge.id,
    expiresAt,
    devOtpPreview: env.NODE_ENV !== "production" ? code : undefined,
  };
}

export async function verifyEmailOtp(params: {
  email: string;
  code: string;
  locale?: SupportedLocale;
  consentAccepted?: boolean;
}) {
  const email = emailSchema.parse(params.email).toLowerCase();
  const code = otpCodeSchema.parse(params.code);
  const locale = params.locale ?? "en";
  const emailHash = hashLookupValue(email);
  const prisma = getPrisma();

  const challenge = await prisma.otpChallenge.findFirst({
    where: {
      emailHash,
      consumedAt: null,
    },
    orderBy: { createdAt: "desc" },
  });

  if (!challenge || challenge.expiresAt <= new Date()) {
    throw new Error("OTP_EXPIRED_OR_NOT_FOUND");
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    throw new Error("OTP_MAX_ATTEMPTS_EXCEEDED");
  }

  const matches = verifyOtpHash(code, challenge.codeHash);
  if (!matches) {
    await prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    await recordAuditEvent({
      action: "AUTH_OTP_FAILED",
      entityType: "OtpChallenge",
      entityId: challenge.id,
      actorType: "USER",
    });
    throw new Error("OTP_INVALID");
  }

  const existingUser = await prisma.user.findUnique({
    where: { emailHash },
    select: { id: true, status: true },
  });

  if (!existingUser && !params.consentAccepted) {
    throw new Error("CONSENT_REQUIRED_FOR_SIGNUP");
  }

  if (existingUser && existingUser.status !== "ACTIVE") {
    throw new Error("ACCOUNT_INACTIVE");
  }

  const user = await prisma.$transaction(async (tx) => {
    await tx.otpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: new Date() },
    });

    if (existingUser) {
      return tx.user.update({
        where: { id: existingUser.id },
        data: { lastLoginAt: new Date(), locale },
      });
    }

    return tx.user.create({
      data: {
        emailHash,
        emailEncrypted: encryptField(email),
        locale,
        lastLoginAt: new Date(),
      },
    });
  });

  if (params.consentAccepted) {
    await recordConsentAndAudit({
      userId: user.id,
      purpose: "PRIVACY_TERMS",
      scope: "email_otp_account_and_planning",
      granted: true,
      policyVersion: CURRENT_PRIVACY_POLICY_VERSION,
    });
  }

  await recordAuditEvent({
    userId: user.id,
    action: existingUser ? "AUTH_LOGIN_SUCCESS" : "AUTH_SIGNUP_SUCCESS",
    entityType: "User",
    entityId: user.id,
    actorType: "USER",
  });

  const sessionBundle = await createUserSession(user.id);
  return {
    user: {
      id: user.id,
      locale: user.locale,
      status: user.status,
    },
    isNewUser: !existingUser,
    ...sessionBundle,
  };
}

/**
 * Retrieves an authenticated user's email server-side only (for OTP step-up delivery / export).
 */
export async function getDecryptedUserEmail(
  userId: string
): Promise<string | null> {
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { emailEncrypted: true, status: true },
  });
  if (!user || user.status !== "ACTIVE") {
    return null;
  }
  try {
    return decryptField(user.emailEncrypted);
  } catch {
    return null;
  }
}

/**
 * Verifies a 6-digit step-up OTP challenge for sensitive actions (Action Card / deletion)
 * without altering session state.
 */
export async function verifyStepUpOtp(params: {
  email: string;
  code: string;
  userId?: string;
}): Promise<{ verifiedAt: Date; challengeId: string }> {
  const email = emailSchema.parse(params.email).toLowerCase();
  const code = otpCodeSchema.parse(params.code);
  const emailHash = hashLookupValue(email);
  const prisma = getPrisma();

  const challenge = await prisma.otpChallenge.findFirst({
    where: {
      emailHash,
      consumedAt: null,
    },
    orderBy: { createdAt: "desc" },
  });

  if (!challenge || challenge.expiresAt <= new Date()) {
    throw new Error("OTP_EXPIRED_OR_NOT_FOUND");
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    throw new Error("OTP_MAX_ATTEMPTS_EXCEEDED");
  }

  const matches = verifyOtpHash(code, challenge.codeHash);
  if (!matches) {
    await prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    await recordAuditEvent({
      userId: params.userId,
      action: "STEP_UP_OTP_FAILED",
      entityType: "OtpChallenge",
      entityId: challenge.id,
      actorType: "USER",
    });
    throw new Error("OTP_INVALID");
  }

  const verifiedAt = new Date();
  await prisma.otpChallenge.update({
    where: { id: challenge.id },
    data: { consumedAt: verifiedAt },
  });

  await recordAuditEvent({
    userId: params.userId,
    action: "STEP_UP_OTP_VERIFIED",
    entityType: "OtpChallenge",
    entityId: challenge.id,
    actorType: "USER",
  });

  return { verifiedAt, challengeId: challenge.id };
}
