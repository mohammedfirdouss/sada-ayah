/** Above this many tracked clients, a request also drops every client whose window has passed. */
const SWEEP_ABOVE = 5_000;

export type RateLimiter = { take(key: string, now?: number): boolean };

/** Sliding window in memory: per process, reset on restart. Enough to stop one client burning the AI budget. */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    take(key, now = Date.now()) {
      const since = now - windowMs;
      if (hits.size > SWEEP_ABOVE) {
        for (const [k, times] of hits) if (times[times.length - 1] <= since) hits.delete(k);
      }
      const recent = (hits.get(key) ?? []).filter((t) => t > since);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      return true;
    },
  };
}
