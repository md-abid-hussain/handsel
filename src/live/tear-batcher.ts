import { LIMITS } from "../../shared/protocol.ts";

export interface TearChunk {
  s: number;
  pts: number[];
}

/** Coordinates kept while disconnected: about 2000 points, a few seconds of tearing. */
export const MAX_BUFFERED_COORDS = 4000;

const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Keeps whole x,y pairs with finite values, clamped to [0, 1] and rounded to
 * 4 decimals. Rounding matters: full doubles would push a 512-coordinate
 * message past the server's byte limit.
 */
export function sanitizePoints(pts: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) {
    const x = pts[i];
    const y = pts[i + 1];
    if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push(round4(clamp01(x)), round4(clamp01(y)));
  }
  return out;
}

/** Splits queued strokes into messages of at most `max` coordinates, in order. */
export function splitChunks(chunks: readonly TearChunk[], max: number = LIMITS.maxCoordsPerTear): TearChunk[] {
  const size = max - (max % 2);
  const out: TearChunk[] = [];
  for (const { s, pts } of chunks) {
    for (let i = 0; i < pts.length; i += size) out.push({ s, pts: pts.slice(i, i + size) });
  }
  return out;
}

/** Ordered buffer of tear points waiting to be sent. */
export class TearBatcher {
  private readonly maxBuffered: number;
  private queue: TearChunk[] = [];
  private coords = 0;

  constructor(maxBuffered: number = MAX_BUFFERED_COORDS) {
    this.maxBuffered = maxBuffered;
  }

  get size(): number {
    return this.coords;
  }

  /** True when `s` differs from the stroke currently being buffered. */
  isNewStroke(s: number): boolean {
    const last = this.queue.at(-1);
    return last !== undefined && last.s !== s;
  }

  push(s: number, pts: readonly number[]): void {
    const clean = sanitizePoints(pts);
    if (clean.length === 0) return;
    const last = this.queue.at(-1);
    if (last && last.s === s) {
      for (const v of clean) last.pts.push(v);
    } else {
      this.queue.push({ s, pts: clean });
    }
    this.coords += clean.length;
    this.trim();
  }

  /** Empties the buffer, returning it split into sendable messages. */
  drain(): TearChunk[] {
    const out = splitChunks(this.queue);
    this.clear();
    return out;
  }

  /** A copy of what is buffered, one entry per stroke. */
  peek(): TearChunk[] {
    return this.queue.map(({ s, pts }) => ({ s, pts: pts.slice() }));
  }

  clear(): void {
    this.queue = [];
    this.coords = 0;
  }

  /** Drops the oldest points once the buffer is over its bound. */
  private trim(): void {
    let excess = this.coords - this.maxBuffered;
    while (excess > 0) {
      const first = this.queue[0];
      if (!first) break;
      const drop = Math.min(first.pts.length, excess + (excess % 2));
      first.pts.splice(0, drop);
      this.coords -= drop;
      excess -= drop;
      if (first.pts.length === 0) this.queue.shift();
    }
  }
}
