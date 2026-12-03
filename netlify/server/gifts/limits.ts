/**
 * Spending brakes for the gift job.
 *
 * Everything here lives in this process's memory only, so it resets whenever
 * the server restarts (Netlify Server scales to zero after about 5 idle
 * minutes). That is acceptable: these limits slow down abuse and cap a bad
 * day's spend; they are not accounting. The provider key's own spending cap
 * is the hard stop.
 */

export type LimitResult = { ok: true } | { ok: false; retryAfterMs: number };

/**
 * At most `limit` hits per `windowMs` for each key (a sliding log of hit
 * times). Driven by an external clock so tests can move time.
 */
export class WindowLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly hits = new Map<string, number[]>();

  constructor(limit: number, windowMs: number, maxKeys = 20_000) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  /** Counts a hit when allowed; otherwise says how long until one is. */
  take(key: string, now: number): LimitResult {
    const since = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > since);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      const oldest = recent[0] ?? now;
      return { ok: false, retryAfterMs: Math.max(1000, oldest + this.windowMs - now) };
    }
    recent.push(now);
    // Re-insert so the Map's order stays least-recently-used first.
    this.hits.delete(key);
    this.hits.set(key, recent);
    if (this.hits.size > this.maxKeys) this.prune(now);
    return { ok: true };
  }

  /** Hits left in the window for this key, without using one. */
  remaining(key: string, now: number): number {
    const since = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > since);
    return Math.max(0, this.limit - recent.length);
  }

  /** Milliseconds until a hit frees up (0 when one is free now). */
  waitFor(key: string, now: number): number {
    if (this.remaining(key, now) > 0) return 0;
    const since = now - this.windowMs;
    const oldest = (this.hits.get(key) ?? []).find((t) => t > since) ?? now;
    return Math.max(1000, oldest + this.windowMs - now);
  }

  size(): number {
    return this.hits.size;
  }

  private prune(now: number): void {
    const since = now - this.windowMs;
    for (const [key, times] of this.hits) {
      if ((times.at(-1) ?? 0) <= since) this.hits.delete(key);
    }
    // Still too many: forget the least recently used.
    for (const key of this.hits.keys()) {
      if (this.hits.size <= this.maxKeys) break;
      this.hits.delete(key);
    }
  }
}

/** A count of model-backed jobs per UTC day. */
export class DailyCap {
  private readonly cap: number;
  private day = "";
  private used = 0;

  constructor(cap: number) {
    this.cap = cap;
  }

  /** Uses one unit if any are left today. */
  take(now: number): boolean {
    this.roll(now);
    if (this.used >= this.cap) return false;
    this.used++;
    return true;
  }

  remaining(now: number): number {
    this.roll(now);
    return Math.max(0, this.cap - this.used);
  }

  private roll(now: number): void {
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.used = 0;
    }
  }
}

/** "in 4 minutes", "in about a minute", for rate-limit messages. */
export function describeWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes <= 1) return "in about a minute";
  return `in ${minutes} minutes`;
}

/** Reads a positive integer from the environment, or the fallback. */
export function envInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}
