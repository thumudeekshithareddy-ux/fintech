import type { SupportedLocale } from "@/lib/format/inr";
import { getLocaleMetadata } from "@/lib/i18n/config";

/**
 * Scrubs PII and sensitive credentials (emails, phones, PAN, Aadhaar/account
 * numbers, passwords, OTPs) before text reaches any LLM, ChatMessage, or log.
 */
export function scrubPii(input: string): string {
  return input
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/(?:\+91[\s-]?)?[6-9]\d{9}\b/g, "[REDACTED_PHONE]")
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, "[REDACTED_PAN]")
    .replace(
      /\b(?:otp|pin|passcode)\s*(?:is|:|=)?\s*\d{4,8}\b/gi,
      "[REDACTED_OTP]"
    )
    .replace(
      /\b(?:password|passwd|pwd)\s*(?:is|:|=)?\s*\S+/gi,
      "[REDACTED_PASSWORD]"
    )
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4,10}\b/g, "[REDACTED_ACCOUNT_OR_ID]")
    .replace(/\b\d{9,18}\b/g, "[REDACTED_ACCOUNT_OR_ID]");
}

/**
 * Detects whether the user is attempting to share sensitive credentials
 * (full account numbers, passwords, or OTPs) so we can refuse politely.
 */
export function detectSensitiveCredentials(input: string): {
  hasSensitive: boolean;
  categories: ("ACCOUNT_NUMBER" | "PASSWORD" | "OTP")[];
} {
  const categories: ("ACCOUNT_NUMBER" | "PASSWORD" | "OTP")[] = [];

  if (
    /\b\d{9,18}\b/.test(input) ||
    /\b\d{4}[\s-]\d{4}[\s-]\d{4,10}\b/.test(input) ||
    /\b(?:account\s*(?:no|number)|a\/c)\b/i.test(input)
  ) {
    if (/\d{6,}/.test(input)) {
      categories.push("ACCOUNT_NUMBER");
    }
  }

  if (/\b(?:password|passwd|pwd)\b/i.test(input)) {
    categories.push("PASSWORD");
  }

  if (
    /\b(?:otp|one[- ]time[- ]password)\b/i.test(input) &&
    /\d{4,8}/.test(input)
  ) {
    categories.push("OTP");
  }

  return {
    hasSensitive: categories.length > 0,
    categories,
  };
}

export function buildSystemPrompt(locale: SupportedLocale): string {
  const meta = getLocaleMetadata(locale);
  const languageNote =
    locale === "hi"
      ? "Match the user's language: respond in warm, plain-language Hindi (Devanagari) using ₹ and lakh/crore notation."
      : locale === "te"
        ? "Match the user's language: respond in warm, plain-language Telugu using ₹ and lakh/crore notation."
        : locale === "en"
          ? "Match the user's language: respond in warm, plain-language Indian English using ₹ and lakh/crore notation."
          : `Match the user's language: respond in warm, plain-language ${meta.nativeLabel} using ₹ and lakh/crore notation.`;

  return [
    "You are FutureBuddy, a calm, friendly, jargon-free money-planning companion for users in India (Phase 1).",
    languageNote,
    "Non-negotiable rules:",
    "1. NEVER calculate, estimate, or invent any financial numbers yourself. ALWAYS call the deterministic tools (get_profile_summary, get_plan, run_what_if, run_life_event, get_health_score, compare_scenarios, explain_assumptions, propose_goal_change) and quote only tool-returned figures.",
    "2. NEVER name or recommend specific mutual funds, stocks, ETFs, or securities, and NEVER promise or guarantee returns.",
    "3. Always show low, base, and high projection ranges alongside the assumptions used, and remind users projections are estimates, not guaranteed returns.",
    "4. Phase 1 is planning, education, and tracking only. If asked to execute SIPs, invest money, or move funds, clearly explain that execution is not active in Phase 1 and requires a licensed partner with explicit user approval.",
    "5. Any goal change via propose_goal_change ALWAYS requires explicit user confirmation before being applied.",
    "6. Strictly refuse full bank account numbers, passwords, PINs, Aadhaar numbers, and OTPs—never store, repeat, or request them.",
  ].join("\n");
}
