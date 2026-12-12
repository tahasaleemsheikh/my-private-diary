/** A simple fixed-window rate limiter kept in memory (one server process). */
export class RateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;
  private now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** Counts one hit for `key`. Returns false when the limit for the window is exceeded. */
  hit(key: string, max: number, windowMs: number): boolean {
    const now = this.now();
    this.sweep(now);
    const b = this.buckets.get(key);
    if (!b || b.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return max >= 1;
    }
    b.count++;
    return b.count <= max;
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
  }
}
