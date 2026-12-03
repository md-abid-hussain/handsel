import { describe, expect, it } from "vitest";
import {
  HELD_GUTTER,
  HELD_HEADROOM,
  HELD_MAX_SCALE,
  flipOffset,
  heldScale,
  looseColumns,
  looseRest,
  pointerLean,
} from "../../src/gift/objects/logic/table";

describe("looseRest", () => {
  it("gives every object a place a little off square, and repeats", () => {
    for (let i = 0; i < 6; i++) {
      const rest = looseRest(i);
      expect(Math.abs(rest.rotate)).toBeGreaterThan(1);
      expect(Math.abs(rest.rotate)).toBeLessThanOrEqual(6);
    }
    expect(looseRest(6)).toEqual(looseRest(0));
    expect(looseRest(-1)).toEqual(looseRest(5));
  });

  it("alternates which way neighbours lean", () => {
    for (let i = 0; i < 5; i++) expect(Math.sign(looseRest(i).rotate)).toBe(-Math.sign(looseRest(i + 1).rotate));
  });
});

describe("looseColumns", () => {
  it("uses two across from 900 px and three from 1240 px", () => {
    expect(looseColumns(900, 6)).toBe(2);
    expect(looseColumns(1239, 6)).toBe(2);
    expect(looseColumns(1240, 6)).toBe(3);
  });

  it("never uses more columns than there are things, and lays four out two and two", () => {
    expect(looseColumns(1600, 1)).toBe(1);
    expect(looseColumns(1600, 2)).toBe(2);
    expect(looseColumns(1600, 3)).toBe(3);
    expect(looseColumns(1600, 4)).toBe(2);
    expect(looseColumns(1600, 5)).toBe(3);
  });
});

describe("heldScale", () => {
  it("grows a small object up to the limit on a wide screen", () => {
    expect(heldScale(340, 300, 1280, 800)).toBe(HELD_MAX_SCALE);
  });

  it("does not grow what already fills a phone's width", () => {
    expect(heldScale(343, 300, 375, 812)).toBe(1);
    expect(heldScale(343 - HELD_GUTTER, 300, 375, 812)).toBeGreaterThan(1);
  });

  it("holds back so a tall object still fits the screen's height", () => {
    const scale = heldScale(340, 600, 1280, 800);
    expect(scale).toBeLessThan(HELD_MAX_SCALE);
    expect(600 * scale).toBeLessThanOrEqual(800 - HELD_HEADROOM + 6);
  });

  it("never draws it smaller than it lies on the table", () => {
    expect(heldScale(340, 2000, 1280, 800)).toBe(1);
    expect(heldScale(500, 300, 375, 812)).toBe(1);
    expect(heldScale(0, 0, 375, 812)).toBe(1);
  });
});

describe("flipOffset", () => {
  it("is the way back to where it was, in the parent's own units", () => {
    expect(flipOffset({ x: 100, y: 400 }, { x: 640, y: 380 })).toEqual({ x: -540, y: 20 });
    expect(flipOffset({ x: 100, y: 400 }, { x: 640, y: 380 }, 1.5)).toEqual({ x: -360, y: 20 / 1.5 });
    expect(flipOffset({ x: 5, y: 5 }, { x: 5, y: 5 }, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe("pointerLean", () => {
  const box = { left: 100, top: 100, width: 200, height: 400 };

  it("is zero at the middle and one at an edge", () => {
    expect(pointerLean(200, 300, box)).toEqual({ x: 0, y: 0 });
    expect(pointerLean(300, 500, box)).toEqual({ x: 1, y: 1 });
    expect(pointerLean(100, 200, box)).toEqual({ x: -1, y: -0.5 });
  });

  it("stops at one beyond the edges, and is level for an empty box", () => {
    expect(pointerLean(2000, -2000, box)).toEqual({ x: 1, y: -1 });
    expect(pointerLean(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
  });
});
