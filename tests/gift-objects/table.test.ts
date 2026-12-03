import { describe, expect, it } from "vitest";
import {
  HELD_GUTTER,
  HELD_HEADROOM,
  HELD_MAX_SCALE,
  flipOffset,
  heldScale,
  COLUMN_MAX,
  COLUMN_MIN,
  SPREAD_MIN,
  packColumns,
  tablePlan,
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

describe("tablePlan", () => {
  it("lays one column on a phone, two on a tablet and three on a laptop", () => {
    expect(tablePlan(343, 6)).toMatchObject({ mode: "stack", columns: 1 });
    expect(tablePlan(720, 6)).toMatchObject({ mode: "spread", columns: 2 });
    expect(tablePlan(836, 6)).toMatchObject({ mode: "spread", columns: 2 });
    expect(tablePlan(1216, 6)).toMatchObject({ mode: "spread", columns: 3 });
    expect(tablePlan(1376, 6)).toMatchObject({ mode: "spread", columns: 3 });
  });

  it("keeps every thing between a comfortable width and a largest one", () => {
    for (const width of [600, 720, 836, 976, 1216, 1376, 2400]) {
      const plan = tablePlan(width, 6);
      expect(plan.columnWidth).toBeGreaterThanOrEqual(COLUMN_MIN);
      expect(plan.columnWidth).toBeLessThanOrEqual(COLUMN_MAX);
      expect(plan.columns * plan.columnWidth + (plan.columns - 1) * plan.gapX).toBeLessThanOrEqual(width);
    }
  });

  it("never uses more columns than there are things, and lays a single thing in a column", () => {
    expect(tablePlan(1376, 1).mode).toBe("stack");
    expect(tablePlan(1376, 2).columns).toBe(2);
    expect(tablePlan(1376, 3).columns).toBe(3);
    expect(tablePlan(1376, 4).columns).toBe(3);
    expect(tablePlan(SPREAD_MIN - 1, 6).mode).toBe("stack");
  });
});

describe("packColumns", () => {
  const plan = { mode: "spread", columns: 3, columnWidth: 400, gapX: 50, gapY: 40 } as const;

  it("fills the first row left to right, then the column with the most room", () => {
    const { at, height, width } = packColumns([200, 500, 400, 160, 300, 220], plan);
    expect(at.map((p) => p.x)).toEqual([0, 450, 900, 0, 0, 900]);
    // The short first thing leaves the most room under it, so the next two go there.
    expect(at[3]!.y - at[0]!.y).toBe(240);
    expect(at[4]!.y - at[3]!.y).toBe(200);
    expect(at[5]!.y - at[2]!.y).toBe(440);
    expect(height).toBe(740);
    expect(width).toBe(1300);
  });

  it("draws a shorter column down to the middle of the tallest", () => {
    const { at, height } = packColumns([200, 500, 400, 160, 300, 220], plan);
    // Left: 200 + 160 + 300 and gaps is the tallest; the middle holds one thing of 500.
    expect(height).toBe(740);
    expect(at[0]!.y).toBe(0);
    expect(at[1]!.y).toBe(120);
    expect(at[2]!.y).toBe(40);
  });

  it("is only as wide as the things need, and copes with nothing", () => {
    expect(packColumns([100, 100], plan).width).toBe(850);
    expect(packColumns([], plan)).toEqual({ at: [], height: 0, width: 400 });
    expect(packColumns([Number.NaN, 50], plan).at[1]).toEqual({ x: 450, y: 0 });
    expect(packColumns([100, 100], plan).at.map((p) => p.y)).toEqual([0, 0]);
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

  it("lets a kind of thing grow further where it is allowed to", () => {
    expect(heldScale(340, 300, 1440, 900, 2.2)).toBeGreaterThan(HELD_MAX_SCALE);
    expect(heldScale(340, 300, 1440, 900, 2.2)).toBeLessThanOrEqual(2.2);
    expect(heldScale(340, 300, 1440, 900, 0.5)).toBe(1);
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
