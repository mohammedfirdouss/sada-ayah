import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("allows the limit per window per key, then refuses until the window slides", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
    expect([0, 1, 2, 3].map((i) => limiter.take("a", 1_000 + i))).toEqual([true, true, true, false]);
    expect(limiter.take("b", 1_004)).toBe(true);
    expect(limiter.take("a", 60_999)).toBe(false);
    expect(limiter.take("a", 61_000)).toBe(true);
  });

  it("does not count refused requests against the window", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000 });
    expect(limiter.take("a", 0)).toBe(true);
    expect(limiter.take("a", 900)).toBe(false);
    expect(limiter.take("a", 1_001)).toBe(true);
  });
});
