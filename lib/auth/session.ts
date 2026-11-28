import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getEnv } from "@/lib/env";
import { hashSecretToken } from "@/lib/db/crypto";
import { getPrisma } from "@/lib/db/prisma";

export const SESSION_COOKIE_NAME = "fb_session";
const SESSION_TTL_DAYS = 14;

function signToken(rawToken: string): string {
  return crypto
    .createHmac("sha256", getEnv().SESSION_SECRET)
    .update(rawToken)
    .digest("base64url");
}

export function packSessionCookie(rawToken: string): string {
  return `${rawToken}.${signToken(rawToken)}`;
}

export function unpackAndVerifySessionCookie(
  cookieValue: string
): string | null {
  const dotIdx = cookieValue.lastIndexOf(".");
  if (dotIdx <= 0) return null;

  const rawToken = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  const expected = signToken(rawToken);

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  return rawToken;
}

export async function createUserSession(userId: string) {
  const prisma = getPrisma();
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSecretToken(rawToken);
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  const session = await prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
  });

  return {
    session,
    cookieValue: packSessionCookie(rawToken),
    expiresAt,
  };
}

export async function setSessionCookie(cookieValue: string, expiresAt: Date) {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: getEnv().NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
}

export async function getAuthenticatedSession() {
  const store = await cookies();
  const rawCookie = store.get(SESSION_COOKIE_NAME)?.value;
  if (!rawCookie) return null;

  const rawToken = unpackAndVerifySessionCookie(rawCookie);
  if (!rawToken) return null;

  const tokenHash = hashSecretToken(rawToken);
  const prisma = getPrisma();
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          locale: true,
          status: true,
          lastLoginAt: true,
        },
      },
    },
  });

  if (
    !session ||
    session.revokedAt !== null ||
    session.expiresAt <= new Date() ||
    session.user.status !== "ACTIVE"
  ) {
    return null;
  }

  return session;
}

export async function revokeCurrentSession() {
  const store = await cookies();
  const rawCookie = store.get(SESSION_COOKIE_NAME)?.value;
  if (rawCookie) {
    const rawToken = unpackAndVerifySessionCookie(rawCookie);
    if (rawToken) {
      const tokenHash = hashSecretToken(rawToken);
      const prisma = getPrisma();
      await prisma.session.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }
  await clearSessionCookie();
}
