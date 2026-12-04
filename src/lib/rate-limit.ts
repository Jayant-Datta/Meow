const DEFAULT_LIMIT = 30;
const DEFAULT_WINDOW_MS = 10 * 60 * 1000;
const MAX_TRACKED_KEYS = 2000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

declare global {
  // eslint-disable-next-line no-var
  var _meowRateBuckets: Map<string, number[]> | undefined;
}

function getBucketMap(): Map<string, number[]> {
  if (!global._meowRateBuckets) {
    global._meowRateBuckets = new Map<string, number[]>();
  }
  return global._meowRateBuckets;
}

/**
 * Lightweight sliding-window per-tenant rate guard for shared `.env` API keys
 * on single-node deployments.
 */
export function checkRateLimit(
  key: string,
  options: { limit?: number; windowMs?: number; nowMs?: number } = {}
): RateLimitResult {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const nowMs = options.nowMs ?? Date.now();
  const cutoff = nowMs - windowMs;

  const buckets = getBucketMap();
  if (buckets.size > MAX_TRACKED_KEYS) {
    for (const [k, stamps] of buckets.entries()) {
      if (stamps.length === 0 || stamps[stamps.length - 1] <= cutoff) {
        buckets.delete(k);
      }
    }
  }

  const prev = buckets.get(key) || [];
  const active = prev.filter((ts) => ts > cutoff);

  if (active.length >= limit) {
    buckets.set(key, active);
    const oldest = active[0] ?? nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec,
    };
  }

  active.push(nowMs);
  buckets.set(key, active);
  return {
    allowed: true,
    remaining: Math.max(0, limit - active.length),
    retryAfterSec: 0,
  };
}

export function resetRateLimits(): void {
  global._meowRateBuckets?.clear();
}

