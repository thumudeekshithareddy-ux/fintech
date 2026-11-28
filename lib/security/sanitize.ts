/**
 * Sanitizes user-supplied plain text inputs (labels, titles, notes, scenario names)
 * by stripping control characters, HTML tags, and normalizing whitespace.
 */
export function sanitizePlainText(input: string, maxLength = 160): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Extracts a safe non-PII client key from Request headers for rate limiting.
 */
export function getRateLimitClientKey(request: Request, scope: string): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ip =
    forwarded?.split(",")[0]?.trim() || realIp?.trim() || "local-client";
  return `${scope}:${ip.slice(0, 64)}`;
}

/**
 * Redacts potential secrets or PII tokens before any server error or audit output.
 */
export function sanitizeErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : String(error ?? "Unknown");
  return raw
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/(?:\+91[\s-]?)?[6-9]\d{9}\b/g, "[REDACTED_PHONE]")
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, "[REDACTED_PAN]")
    .replace(/\b\d{9,18}\b/g, "[REDACTED_NUMBER]")
    .slice(0, 200);
}
