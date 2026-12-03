import { describe, expect, it } from "vitest";
import { REVEAL_AT, coverageOf, createCoverage, isRevealed, scratch } from "../../src/gift/objects/logic/coverage";

const W = 200;
const H = 80;

describe("scratch coverage grid", () => {
  it("starts untouched", () => {
    const grid = createCoverage(10, 4);
    expect(grid.cells.length).toBe(40);
    expect(coverageOf(grid)).toBe(0);
    expect(isRevealed(grid)).toBe(false);
  });

  it("marks only the cells whose centres the coin passed over", () => {
    const grid = createCoverage(10, 4); // cells are 20 x 20, centres at 10, 30, ...
    const added = scratch(grid, { x: 10, y: 10 }, { x: 10, y: 10 }, 5, W, H);
    expect(added).toBe(1);
    expect(grid.cells[0]).toBe(1);
    expect(grid.cells[1]).toBe(0);
  });

  it("marks a whole row along a stroke, and never counts a cell twice", () => {
    const grid = createCoverage(10, 4);
    expect(scratch(grid, { x: 0, y: 10 }, { x: 200, y: 10 }, 6, W, H)).toBe(10);
    expect(scratch(grid, { x: 0, y: 10 }, { x: 200, y: 10 }, 6, W, H)).toBe(0);
    expect(coverageOf(grid)).toBeCloseTo(0.25);
  });

  it("reveals once about 55% is scratched", () => {
    expect(REVEAL_AT).toBeCloseTo(0.55);
    const grid = createCoverage(10, 4);
    scratch(grid, { x: 0, y: 10 }, { x: 200, y: 10 }, 6, W, H);
    scratch(grid, { x: 0, y: 30 }, { x: 200, y: 30 }, 6, W, H);
    expect(coverageOf(grid)).toBeCloseTo(0.5);
    expect(isRevealed(grid)).toBe(false);
    scratch(grid, { x: 0, y: 50 }, { x: 40, y: 50 }, 6, W, H);
    expect(coverageOf(grid)).toBeCloseTo(0.55);
    expect(isRevealed(grid)).toBe(true);
  });

  it("covers diagonal strokes by distance to the segment", () => {
    const grid = createCoverage(10, 4);
    scratch(grid, { x: 0, y: 0 }, { x: 200, y: 80 }, 4, W, H);
    // Only cells whose centres lie within the coin's radius of the stroke are marked.
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 10; col++) {
        const cx = (col + 0.5) * 20;
        const cy = (row + 0.5) * 20;
        // Distance from the centre to the line y = 0.4x.
        const d = Math.abs(0.4 * cx - cy) / Math.hypot(0.4, 1);
        expect(grid.cells[row * 10 + col]).toBe(d <= 4 ? 1 : 0);
      }
    }
  });

  it("ignores strokes off the foil and bad sizes", () => {
    const grid = createCoverage(10, 4);
    expect(scratch(grid, { x: -100, y: -100 }, { x: -50, y: -50 }, 10, W, H)).toBe(0);
    expect(scratch(grid, { x: 10, y: 10 }, { x: 10, y: 10 }, 10, 0, H)).toBe(0);
    expect(scratch(grid, { x: 10, y: 10 }, { x: 10, y: 10 }, 0, W, H)).toBe(0);
    expect(coverageOf(grid)).toBe(0);
  });

  it("a big enough coin clears everything", () => {
    const grid = createCoverage(16, 6);
    scratch(grid, { x: 100, y: 40 }, { x: 100, y: 40 }, 500, W, H);
    expect(coverageOf(grid)).toBe(1);
  });
});
