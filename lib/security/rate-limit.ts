export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  limit: number;
}

const buckets = new Map<string, number[]>();

/**
 * Fixed-horizon sliding-window rate limiter for API routes (OTP, chat, actions, privacy).
 */
export function checkRateLimit(
  key: string,
  config: RateLimitConfig,
  nowMs = Date.now()
): RateLimitResult {
  const cutoff = nowMs - config.windowMs;
  const existing = buckets.get(key) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= config.maxRequests) {
    buckets.set(key, active);
    const oldest = active[0] ?? nowMs;
    const retryAfterMs = Math.max(1000, config.windowMs - (nowMs - oldest));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      limit: config.maxRequests,
    };
  }

  active.push(nowMs);
  buckets.set(key, active);

  if (buckets.size > 5000) {
    for (const [k, timestamps] of buckets.entries()) {
      const valid = timestamps.filter((ts) => ts > cutoff);
      if (valid.length === 0) {
        buckets.delete(k);
      } else {
        buckets.set(k, valid);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, config.maxRequests - active.length),
    retryAfterSeconds: 0,
    limit: config.maxRequests,
  };
}

export function buildRateLimitHeaders(result: RateLimitResult): HeadersInit {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    ...(result.allowed
      ? {}
      : { "Retry-After": String(result.retryAfterSeconds) }),
  };
}

export function resetRateLimitStoreForTests(): void {
  buckets.clear();
}
