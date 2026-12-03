/** Token bucket driven by an external clock, so it needs no timers. */
export class TokenBucket {
  private readonly perSecond: number;
  private readonly burst: number;
  private tokens: number;
  private last: number;

  constructor(perSecond: number, burst: number, now: number) {
    this.perSecond = perSecond;
    this.burst = burst;
    this.tokens = burst;
    this.last = now;
  }

  take(now: number): boolean {
    const elapsed = Math.max(0, now - this.last) / 1000;
    this.tokens = Math.min(this.burst, this.tokens + elapsed * this.perSecond);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

export interface RateSpec {
  perSecond: number;
  burst: number;
}

export interface RateLimits {
  /** Every frame, checked before parsing. */
  frame: RateSpec;
  tear: RateSpec;
  cursor: RateSpec;
  react: RateSpec;
  note: RateSpec;
  /** hello, phase, ping. */
  misc: RateSpec;
  /** Invalid frames; the socket is closed when this runs dry. */
  bad: RateSpec;
}

export const DEFAULT_RATE_LIMITS: RateLimits = {
  frame: { perSecond: 200, burst: 400 },
  tear: { perSecond: 80, burst: 160 },
  cursor: { perSecond: 30, burst: 30 },
  react: { perSecond: 6, burst: 12 },
  // About one every 2 s; a burst of 2 absorbs network jitter.
  note: { perSecond: 0.5, burst: 2 },
  misc: { perSecond: 5, burst: 10 },
  bad: { perSecond: 0.5, burst: 10 },
};

export type BucketName = keyof RateLimits;

export function makeBuckets(limits: RateLimits, now: number): Record<BucketName, TokenBucket> {
  const make = (s: RateSpec) => new TokenBucket(s.perSecond, s.burst, now);
  return {
    frame: make(limits.frame),
    tear: make(limits.tear),
    cursor: make(limits.cursor),
    react: make(limits.react),
    note: make(limits.note),
    misc: make(limits.misc),
    bad: make(limits.bad),
  };
}
