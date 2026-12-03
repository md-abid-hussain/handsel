import { describe, expect, it } from "vitest";
import { rng } from "../../shared/rng";
import { CoverageGrid, TornMask } from "../../src/tear/coverage";
import { TearBuilder, tearStroke } from "../../src/tear/geometry";

const rect = (x0: number, y0: number, x1: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1];

function coverOf(pieces: { hole: number[] }[]): CoverageGrid {
  const grid = new CoverageGrid(48);
  for (const p of pieces) grid.markPolygon(p.hole, p.hole.length / 2);
  return grid;
}

describe("coverage grid", () => {
  it("starts empty", () => {
    expect(new CoverageGrid().fraction).toBe(0);
  });

  it("marks exactly the cells whose centres are inside", () => {
    const grid = new CoverageGrid(48);
    expect(grid.markPolygon(rect(0.25, 0.25, 0.75, 0.75), 4)).toBe(24 * 24);
    expect(grid.fraction).toBe(0.25);
  });

  it("counts a cell once however often it is covered", () => {
    const grid = new CoverageGrid(48);
    grid.markPolygon(rect(0, 0, 0.5, 1), 4);
    expect(grid.markPolygon(rect(0, 0, 0.5, 1), 4)).toBe(0);
    grid.markPolygon(rect(0.25, 0, 0.75, 1), 4);
    expect(grid.fraction).toBeCloseTo(0.75, 10);
    grid.markPolygon(rect(-1, -1, 2, 2), 4);
    expect(grid.fraction).toBe(1);
  });

  it("uses the non-zero rule, like canvas fill", () => {
    // Two overlapping squares in one path, same winding: the overlap stays filled.
    const grid = new CoverageGrid(10);
    const twice = [...rect(0, 0, 0.6, 1), ...rect(0, 0, 0.6, 1)];
    grid.markPolygon(twice, 8);
    expect(grid.count).toBe(60);
  });

  it("ignores degenerate input", () => {
    const grid = new CoverageGrid();
    expect(grid.markPolygon([0, 0, 1, 1], 2)).toBe(0);
    expect(grid.fraction).toBe(0);
  });

  it("measures a full-width tear as a strip of the paper", () => {
    const pts: number[] = [];
    for (let x = 0.0; x <= 1.0; x += 0.008) pts.push(x, 0.5);
    const fraction = coverOf(tearStroke(4, 1, pts)).fraction;
    // About 17% of the width tall, in a paper 1.2 widths tall.
    expect(fraction).toBeGreaterThan(0.09);
    expect(fraction).toBeLessThan(0.2);
  });

  it("remembers who tore each cell, so fibres can tell old holes from the crack just torn", () => {
    const mask = new TornMask(100);
    mask.markTorn(rect(0.1, 0.1, 0.3, 0.3), 4, 7, 0.5);
    mask.markTorn(rect(0.2, 0.2, 0.4, 0.4), 4, 9, 0.1);
    expect(mask.tornBefore(0.5, 0.5, 7, 0.5, 0.05)).toBe(false); // never torn
    expect(mask.tornBefore(0.15, 0.15, 9, 0.2, 0.05)).toBe(true); // another stroke's hole
    expect(mask.tornBefore(0.15, 0.15, 7, 0.52, 0.05)).toBe(false); // own, just now
    expect(mask.tornBefore(0.15, 0.15, 7, 0.6, 0.05)).toBe(true); // own, long ago
    // The first stroke to tear a cell owns it.
    expect(mask.tornBefore(0.25, 0.25, 7, 0.5, 0.05)).toBe(false);
    expect(mask.tornBefore(0.35, 0.35, 9, 0.1, 0.05)).toBe(false);
    mask.clear();
    expect(mask.tornBefore(0.15, 0.15, 9, 0.2, 0.05)).toBe(false);
  });

  it("gives the same progress however the points were split, and in any order of strokes", () => {
    const r = rng(9);
    const strokes = [1, 2, 3].map((id) => {
      const pts: number[] = [];
      let x = r();
      let y = r();
      for (let i = 0; i < 60; i++) {
        x = Math.min(1, Math.max(0, x + (r() - 0.5) * 0.03));
        y = Math.min(1, Math.max(0, y + (r() - 0.5) * 0.03));
        pts.push(x, y);
      }
      return { id, pts };
    });
    const whole = coverOf(strokes.flatMap((s) => tearStroke(5, s.id, s.pts)));

    const split = new CoverageGrid(48);
    for (const s of [...strokes].reverse()) {
      const b = new TearBuilder(5, s.id);
      for (let i = 0; i < s.pts.length; i += 2) {
        b.push(s.pts[i]!, s.pts[i + 1]!, (p) => split.markPolygon(p.hole.data, p.hole.n));
      }
    }
    expect(split.fraction).toBe(whole.fraction);
    expect(Array.from(split.cells)).toEqual(Array.from(whole.cells));
    expect(whole.fraction).toBeGreaterThan(0);
  });
});
