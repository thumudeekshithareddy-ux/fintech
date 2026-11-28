import { z } from "zod";

const DEV_SESSION_SECRET =
  "dev-only-session-secret-minimum-32-chars-futurebuddy";
const DEV_ENCRYPTION_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const DEV_OTP_PEPPER = "dev-only-otp-pepper-minimum-16-chars";
const DEV_DATABASE_URL =
  "postgresql://postgres:postgres@localhost:5432/futurebuddy?schema=public";

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    DATABASE_URL: z.string().min(1).optional(),
    SESSION_SECRET: z.string().min(32).optional(),
    ENCRYPTION_KEY: z
      .string()
      .regex(
        /^[0-9a-fA-F]{64}$/,
        "ENCRYPTION_KEY must be 64 hex chars (32 bytes)"
      )
      .optional(),
    OTP_PEPPER: z.string().min(16).optional(),
    LLM_PROVIDER: z
      .enum(["mock", "gemini", "openai-compatible"])
      .default("mock"),
    GEMINI_API_KEY: z.string().optional(),
    LLM_BASE_URL: z.string().url().optional().or(z.literal("")),
    LLM_API_KEY: z.string().optional(),
    LLM_MODEL: z.string().min(1).default("gemini-2.5-flash"),
  })
  .superRefine((val, ctx) => {
    const isProd = val.NODE_ENV === "production";

    if (isProd && !val.DATABASE_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["DATABASE_URL"],
        message: "DATABASE_URL is required in production",
      });
    }
    if (isProd && !val.SESSION_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["SESSION_SECRET"],
        message: "SESSION_SECRET (>=32 chars) is required in production",
      });
    }
    if (isProd && !val.ENCRYPTION_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ENCRYPTION_KEY"],
        message: "ENCRYPTION_KEY (64 hex chars) is required in production",
      });
    }
    if (isProd && !val.OTP_PEPPER) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["OTP_PEPPER"],
        message: "OTP_PEPPER (>=16 chars) is required in production",
      });
    }
    if (val.LLM_PROVIDER === "gemini" && !val.GEMINI_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["GEMINI_API_KEY"],
        message: "GEMINI_API_KEY is required when LLM_PROVIDER=gemini",
      });
    }
    if (val.LLM_PROVIDER === "openai-compatible" && !val.LLM_BASE_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["LLM_BASE_URL"],
        message: "LLM_BASE_URL is required when LLM_PROVIDER=openai-compatible",
      });
    }
  });

export type ValidatedEnv = {
  NODE_ENV: "development" | "test" | "production";
  DATABASE_URL: string;
  SESSION_SECRET: string;
  ENCRYPTION_KEY: string;
  OTP_PEPPER: string;
  LLM_PROVIDER: "mock" | "gemini" | "openai-compatible";
  GEMINI_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_API_KEY?: string;
  LLM_MODEL: string;
};

export function parseEnv(
  raw: Record<string, string | undefined>
): ValidatedEnv {
  const parsed = envSchema.parse(raw);
  return {
    NODE_ENV: parsed.NODE_ENV,
    DATABASE_URL: parsed.DATABASE_URL ?? DEV_DATABASE_URL,
    SESSION_SECRET: parsed.SESSION_SECRET ?? DEV_SESSION_SECRET,
    ENCRYPTION_KEY: parsed.ENCRYPTION_KEY ?? DEV_ENCRYPTION_KEY,
    OTP_PEPPER: parsed.OTP_PEPPER ?? DEV_OTP_PEPPER,
    LLM_PROVIDER: parsed.LLM_PROVIDER,
    GEMINI_API_KEY: parsed.GEMINI_API_KEY || undefined,
    LLM_BASE_URL: parsed.LLM_BASE_URL || undefined,
    LLM_API_KEY: parsed.LLM_API_KEY || undefined,
    LLM_MODEL: parsed.LLM_MODEL,
  };
}

let cachedEnv: ValidatedEnv | null = null;

export function getEnv(): ValidatedEnv {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCacheForTesting(): void {
  cachedEnv = null;
}
