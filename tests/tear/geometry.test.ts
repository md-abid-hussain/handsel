import { describe, expect, it } from "vitest";
import { hash, rng } from "../../shared/rng";
import { snapshotPiece, TearBuilder, tearStroke, type PieceSnapshot } from "../../src/tear/geometry";
import { hash2 } from "../../src/tear/noise";
import { TEAR } from "../../src/tear/tuning";

/** A wavy stroke with sampler-like spacing, flat normalised x,y pairs. */
function wavy(n = 80, seed = 1): number[] {
  const r = rng(seed);
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    pts.push(0.1 + t * 0.75 + (r() - 0.5) * 0.004, 0.3 + Math.sin(t * 6) * 0.12 + (r() - 0.5) * 0.004);
  }
  return pts;
}

/** Feeds `pts` through one builder in the given chunk sizes (in points). */
function inChunks(seed: number, id: number, pts: number[], sizes: number[]): PieceSnapshot[] {
  const builder = new TearBuilder(seed, id);
  const out: PieceSnapshot[] = [];
  let at = 0;
  let s = 0;
  while (at < pts.length) {
    const take = Math.max(1, sizes[s++ % sizes.length]!) * 2;
    const chunk = pts.slice(at, at + take);
    for (let i = 0; i < chunk.length; i += 2) builder.push(chunk[i]!, chunk[i + 1]!, (p) => out.push(snapshotPiece(p)));
    at += take;
  }
  return out;
}

function randomSizes(seed: number): number[] {
  const r = rng(seed);
  return Array.from({ length: 30 }, () => 1 + Math.floor(r() * 9));
}

describe("noise", () => {
  it("hash2 is exactly the shared hash for two integers", () => {
    const r = rng(42);
    for (let i = 0; i < 500; i++) {
      const a = Math.floor(r() * 2 ** 32);
      const b = Math.floor((r() - 0.5) * 2 ** 20);
      expect(hash2(a, b)).toBe(hash(a, b));
    }
  });
});

describe("tear geometry", () => {
  it("gives the same outline whether points arrive whole or in random splits", () => {
    const pts = wavy();
    const whole = tearStroke(7, 3, pts);
    expect(whole.length).toBe(pts.length / 2);
    for (let trial = 0; trial < 12; trial++) {
      expect(inChunks(7, 3, pts, randomSizes(100 + trial))).toEqual(whole);
    }
  });

  it("is reproducible for the same seed and stroke, and differs between strokes", () => {
    const pts = wavy(40);
    expect(tearStroke(99, 1, pts)).toEqual(tearStroke(99, 1, pts));
    expect(tearStroke(99, 2, pts)[10]!.hole).not.toEqual(tearStroke(99, 1, pts)[10]!.hole);
    expect(tearStroke(98, 1, pts)[10]!.hole).not.toEqual(tearStroke(99, 1, pts)[10]!.hole);
  });

  it("starts with a puncture and adds one piece per further point", () => {
    const pieces = tearStroke(1, 1, wavy(20));
    expect(pieces[0]!.index).toBe(0);
    expect(pieces[0]!.distance).toBe(0);
    pieces.slice(1).forEach((p, i) => {
      expect(p.index).toBe(i + 1);
      expect(p.distance).toBeGreaterThan(0);
    });
  });

  it("drops repeated points and starts a fresh puncture after an impossible jump", () => {
    const pieces = tearStroke(1, 1, [0.2, 0.2, 0.2, 0.2, 0.21, 0.2, 0.8, 0.8, 0.81, 0.8]);
    expect(pieces.map((p) => p.index)).toEqual([0, 1, 0, 1]);
  });

  it("emits closed outlines in normalised space near the stroke", () => {
    const pts = wavy();
    for (const p of tearStroke(5, 5, pts)) {
      expect(p.hole.length).toBeGreaterThanOrEqual(6 * 2);
      for (let i = 0; i < p.hole.length; i += 2) {
        expect(Number.isFinite(p.hole[i]!)).toBe(true);
        expect(p.hole[i]!).toBeGreaterThan(-0.2);
        expect(p.hole[i]!).toBeLessThan(1.2);
      }
      expect(p.fibres.length % 6).toBe(0);
      expect(p.tufts.length % 4).toBe(0);
    }
  });

  /** Width of a piece's body across a horizontal stroke, in paper widths (y is scaled by aspect). */
  function heightAt(p: PieceSnapshot, x: number): number {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < p.hole.length; i += 2) {
      if (Math.abs(p.hole[i]! - x) < 0.004) {
        lo = Math.min(lo, p.hole[i + 1]!);
        hi = Math.max(hi, p.hole[i + 1]!);
      }
    }
    return (hi - lo) * TEAR.aspect;
  }

  it("tears a strip roughly 14-20% of the paper wide, narrower at the start", () => {
    const pts: number[] = [];
    for (let x = 0.05; x <= 0.95; x += 0.008) pts.push(x, 0.5);
    const pieces = tearStroke(11, 4, pts);
    const widths = pieces.slice(20, -10).map((p) => heightAt(p, p.x));
    const mean = widths.reduce((a, b) => a + b, 0) / widths.length;
    expect(mean).toBeGreaterThan(0.14);
    expect(mean).toBeLessThan(0.2);
    expect(Math.min(...widths)).toBeGreaterThan(0.08);
    expect(Math.max(...widths)).toBeLessThan(0.28);
    // Narrower where it starts.
    expect(heightAt(pieces[2]!, pieces[2]!.x)).toBeLessThan(mean * 0.8);
  });

  it("runs on ahead of the last point as a crack that narrows to a point", () => {
    const pts: number[] = [];
    for (let x = 0.1; x <= 0.6; x += 0.01) pts.push(x, 0.5);
    const last = tearStroke(3, 9, pts).at(-1)!;
    // The tip is the furthest point of the hole along the direction of travel.
    let tipX = -Infinity;
    for (let i = 0; i < last.hole.length; i += 2) tipX = Math.max(tipX, last.hole[i]!);
    expect(tipX).toBeGreaterThan(last.x + TEAR.halfWidth * 0.5);
    const body = heightAt(last, last.x - 0.004);
    expect(heightAt(last, tipX - 0.003)).toBeLessThan(body * 0.5);
  });

  it("looks the same across and down the paper (isotropic in paper widths)", () => {
    const across: number[] = [];
    const down: number[] = [];
    for (let i = 0; i < 80; i++) {
      across.push(0.1 + i * 0.009, 0.5);
      down.push(0.5, 0.1 + (i * 0.009) / TEAR.aspect);
    }
    const a = tearStroke(2, 2, across);
    const d = tearStroke(2, 2, down);
    // Same seed and same arc lengths: the down stroke is the across stroke turned a quarter.
    const pa = a[50]!.hole;
    const pd = d[50]!.hole;
    expect(pd.length).toBe(pa.length);
    for (let i = 0; i < pa.length; i += 2) {
      const ax = pa[i]! - a[50]!.x;
      const ay = (pa[i + 1]! - a[50]!.y) * TEAR.aspect;
      const dx = pd[i]! - d[50]!.x;
      const dy = (pd[i + 1]! - d[50]!.y) * TEAR.aspect;
      expect(dx).toBeCloseTo(-ay, 9);
      expect(dy).toBeCloseTo(ax, 9);
    }
  });
});
