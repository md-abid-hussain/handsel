/**
 * Deterministic lattice noise for torn edges. Pure maths, no DOM.
 */

/**
 * `hash(a, b)` from shared/rng.ts, unrolled for two integers so the hot
 * geometry loops do not allocate a rest-parameter array per call.
 * tests/tear/noise.test.ts checks it matches the shared helper exactly.
 */
export function hash2(a: number, b: number): number {
  let h = 0x811c9dc5;
  h ^= a | 0;
  h = Math.imul(h, 0x01000193);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= b | 0;
  h = Math.imul(h, 0x01000193);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return (h ^ (h >>> 15)) >>> 0;
}

/** Value in [-1, 1) for integer lattice point `k` of a noise channel. */
export function lattice(channel: number, k: number): number {
  return hash2(channel, k) / 2147483648 - 1;
}

/** Value in [0, 1) for integer lattice point `k` of a noise channel. */
export function unit(channel: number, k: number): number {
  return hash2(channel, k) / 4294967296;
}

/**
 * Piecewise-linear value noise in [-1, 1]. Straight runs between random
 * heights give the sharp zigzags of a torn fibre edge (smooth noise looks
 * like a wavy cut instead).
 */
export function zigzag(channel: number, x: number): number {
  const k = Math.floor(x);
  const a = lattice(channel, k);
  return a + (lattice(channel, k + 1) - a) * (x - k);
}

/** Smoothly interpolated value noise in [-1, 1], for slow changes in width. */
export function smoothNoise(channel: number, x: number): number {
  const k = Math.floor(x);
  const f = x - k;
  const a = lattice(channel, k);
  return a + (lattice(channel, k + 1) - a) * f * f * (3 - 2 * f);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
