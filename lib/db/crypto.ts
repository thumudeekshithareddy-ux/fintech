import crypto from "node:crypto";
import { getEnv } from "@/lib/env";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const VERSION_PREFIX = "v1";

function getKeyBuffer(hexKey?: string): Buffer {
  const key = hexKey ?? getEnv().ENCRYPTION_KEY;
  return Buffer.from(key, "hex");
}

/**
 * Encrypts sensitive PII fields using AES-256-GCM before persisting to PostgreSQL.
 */
export function encryptField(plaintext: string, hexKey?: string): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, getKeyBuffer(hexKey), iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    VERSION_PREFIX,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

/**
 * Decrypts a field encrypted by `encryptField`.
 */
export function decryptField(payload: string, hexKey?: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error("Invalid encrypted field format");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    getKeyBuffer(hexKey),
    Buffer.from(ivB64, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/**
 * Deterministic keyed HMAC-SHA256 hash for lookups (e.g., normalized email)
 * without storing plaintext PII in indexed columns or logs.
 */
export function hashLookupValue(value: string, pepper?: string): string {
  const secret = pepper ?? getEnv().OTP_PEPPER;
  return crypto
    .createHmac("sha256", secret)
    .update(value.trim().toLowerCase())
    .digest("hex");
}

/**
 * Constant-time SHA-256 hash for session tokens and OTP codes.
 */
export function hashSecretToken(value: string, pepper?: string): string {
  const secret = pepper ?? getEnv().OTP_PEPPER;
  return crypto.createHmac("sha256", secret).update(value).digest("hex");
}
