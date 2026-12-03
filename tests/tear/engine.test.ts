import { describe, expect, it } from "vitest";
import { rng } from "../../shared/rng";
import type { TearEngine, TearInfo } from "../../src/tear/contract";
import { CoverageGrid } from "../../src/tear/coverage";
import { createTearEngine, PAPERS } from "../../src/tear";
import { tearStroke } from "../../src/tear/geometry";
import { SURFACE } from "../../src/tear/tuning";
import { asCanvas, mockStage, type MockCanvas, type Op } from "./mock-canvas";

const style = PAPERS[2]!;

function walk(seed: number, n: number): number[] {
  const r = rng(seed);
  let x = 0.2 + r() * 0.6;
  let y = 0.2 + r() * 0.6;
  let a = r() * 6.28;
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    a += (r() - 0.5) * 0.5;
    x = Math.min(1, Math.max(0, x + Math.cos(a) * 0.009));
    y = Math.min(1, Math.max(0, y + Math.sin(a) * 0.009));
    pts.push(x, y);
  }
  return pts;
}

function engineOn(canvas: MockCanvas, extra: Partial<Parameters<typeof createTearEngine>[0]> = {}): TearEngine {
  return createTearEngine({ canvas: asCanvas(canvas), style, ...extra });
}

/** Feeds a stroke in chunks of the given sizes (in points). */
function feed(engine: TearEngine, id: number, pts: number[], sizes: number[], silent = false): void {
  let at = 0;
  let s = 0;
  while (at < pts.length) {
    const take = sizes[s++ % sizes.length]! * 2;
    engine.addPoints(id, pts.slice(at, at + take), silent);
    at += take;
  }
}

const drawsPattern = (ops: Op[]) => ops.some((op) => op[0] === "drawImage" && op[1] === "canvas" && op.length === 4);

describe("tear engine", () => {
  it("sizes the backing store from CSS size and device pixel ratio, capped", () => {
    const { canvas, win } = mockStage(300, 360);
    win.devicePixelRatio = 3;
    engineOn(canvas);
    expect([canvas.width, canvas.height]).toEqual([600, 720]);

    const big = mockStage(1000, 1200);
    big.win.devicePixelRatio = 2;
    engineOn(big.canvas);
    expect(Math.max(big.canvas.width, big.canvas.height)).toBe(SURFACE.maxSide);
  });

  it("draws the same picture however the points of a stroke are split", () => {
    const pts = walk(3, 90);
    const a = mockStage();
    const b = mockStage();
    const ea = engineOn(a.canvas);
    const eb = engineOn(b.canvas);
    const fa = a.canvas.ops.length;
    const fb = b.canvas.ops.length;
    feed(ea, 1, pts, [90]);
    feed(eb, 1, pts, [1, 4, 2, 9, 3, 1, 7]);
    expect(b.canvas.since(fb)).toEqual(a.canvas.since(fa));
    expect(eb.progress).toBe(ea.progress);
  });

  it("draws only the new piece on each call, never the whole paper again", () => {
    const { canvas } = mockStage();
    const engine = engineOn(canvas);
    const pts = walk(5, 40);
    engine.addPoints(1, pts.slice(0, 60));
    const before = canvas.ops.length;
    engine.addPoints(1, pts.slice(60, 62));
    const ops = canvas.since(before);
    expect(drawsPattern(ops)).toBe(false);
    expect(ops.filter((op) => op[0] === "fill")).toHaveLength(3); // feather, rim, hole
    expect(ops.length).toBeLessThan(520);
  });

  it("rebuilds the same picture from its stroke log after a resize", () => {
    const s1 = walk(8, 70);
    const s2 = walk(9, 50);
    const a = mockStage(200, 240);
    const ea = engineOn(a.canvas);
    feed(ea, 1, s1, [5]);
    feed(ea, 2, s2, [3]);
    a.canvas.clientWidth = 250;
    a.canvas.clientHeight = 300;
    const mark = a.canvas.ops.length;
    ea.resize();

    const b = mockStage(250, 300);
    const eb = engineOn(b.canvas);
    feed(eb, 1, s1, [70]);
    feed(eb, 2, s2, [50]);
    expect(a.canvas.since(mark)).toEqual(b.canvas.ops);
    expect(ea.progress).toBe(eb.progress);
  });

  it("does nothing on resize when the size has not changed", () => {
    const { canvas } = mockStage();
    const engine = engineOn(canvas);
    engine.addPoints(1, walk(1, 10));
    const mark = canvas.ops.length;
    engine.resize();
    expect(canvas.ops.length).toBe(mark);
  });

  it("reports progress from the coverage grid of the pure geometry", () => {
    const { canvas } = mockStage();
    const seen: number[] = [];
    const engine = engineOn(canvas, { onProgress: (f) => seen.push(f) });
    const strokes = [walk(11, 80), walk(12, 80)];
    strokes.forEach((pts, i) => feed(engine, i + 1, pts, [4]));
    const grid = new CoverageGrid();
    strokes.forEach((pts, i) => {
      for (const p of tearStroke(style.seed, i + 1, pts)) grid.markPolygon(p.hole, p.hole.length / 2);
    });
    expect(engine.progress).toBe(grid.fraction);
    expect(engine.progress).toBeGreaterThan(0);
    expect(seen.at(-1)).toBe(engine.progress);
    expect(seen).toEqual([...seen].sort((x, y) => x - y));
  });

  it("reports every new segment to onTear, with distance and position", () => {
    const { canvas } = mockStage();
    const tears: TearInfo[] = [];
    const engine = engineOn(canvas, { onTear: (t) => tears.push(t) });
    const pts = walk(4, 30);
    feed(engine, 1, pts, [3]);
    expect(tears).toHaveLength(29);
    expect(tears[0]!.speed).toBe(0);
    for (const t of tears) {
      expect(t.distance).toBeGreaterThan(0);
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThanOrEqual(1);
    }
    expect(tears.at(-1)!.x).toBe(pts.at(-2));
  });

  it("applies silent strokes instantly, without onTear or scraps", () => {
    const { canvas, scraps, win } = mockStage();
    const tears: TearInfo[] = [];
    const engine = engineOn(canvas, { scrapsCanvas: asCanvas(scraps), onTear: (t) => tears.push(t) });
    const mark = scraps.ops.length;
    feed(engine, 1, walk(6, 120), [10], true);
    expect(tears).toHaveLength(0);
    expect(win.pendingFrames).toBe(0);
    expect(scraps.ops.length).toBe(mark);
    expect(engine.progress).toBeGreaterThan(0);
  });

  it("throws scraps for live tearing, and stops animating once they have fallen", () => {
    const { canvas, scraps, win } = mockStage();
    const engine = engineOn(canvas, { scrapsCanvas: asCanvas(scraps) });
    feed(engine, 1, walk(7, 150), [3]);
    expect(win.pendingFrames).toBe(1);
    let t = 0;
    for (let i = 0; i < 400 && win.pendingFrames > 0; i++) win.runFrames((t += 16));
    expect(win.pendingFrames).toBe(0);
    expect(scraps.ops.some((op) => op[0] === "drawImage")).toBe(true);
    expect(scraps.ops.at(-1)![0]).toBe("clearRect");
  });

  it("falls away on finish, then resolves with the canvas clear", async () => {
    const { canvas, scraps, win } = mockStage();
    const engine = engineOn(canvas, { scrapsCanvas: asCanvas(scraps) });
    feed(engine, 1, walk(2, 60), [6]);
    const p = engine.finish();
    expect(engine.finish()).toBe(p);
    expect(canvas.ops.some((op) => op[0] === "clip")).toBe(false);
    let t = 1000;
    for (let i = 0; i < 200 && engine.progress < 1; i++) win.runFrames((t += 16));
    await p;
    // About 0.9 s, measured from the first frame.
    expect(t - 1016).toBeGreaterThan(800);
    expect(t - 1016).toBeLessThan(1000);
    expect(engine.progress).toBe(1);
    expect(canvas.ops.some((op) => op[0] === "clip")).toBe(true);
    expect(canvas.ops.at(-1)![0]).toBe("clearRect");
    // Torn paper is gone: further points do nothing.
    const mark = canvas.ops.length;
    engine.addPoints(1, [0.5, 0.5, 0.52, 0.5]);
    expect(canvas.ops.length).toBe(mark);
  });

  it("fades instead, with no scraps, when motion is reduced", async () => {
    const { canvas, scraps, win } = mockStage();
    win.reducedMotion = true;
    const engine = engineOn(canvas, { scrapsCanvas: asCanvas(scraps) });
    feed(engine, 1, walk(2, 60), [6]);
    expect(win.pendingFrames).toBe(0);
    const p = engine.finish();
    let t = 0;
    for (let i = 0; i < 100 && win.pendingFrames > 0; i++) win.runFrames((t += 16));
    await p;
    expect(t).toBeLessThan(600);
    expect(canvas.ops.some((op) => op[0] === "clip")).toBe(false);
  });

  it("resets to fresh paper, optionally in a new style", () => {
    const { canvas } = mockStage();
    const seen: number[] = [];
    const engine = engineOn(canvas, { onProgress: (f) => seen.push(f) });
    feed(engine, 1, walk(2, 60), [6]);
    engine.reset(PAPERS[0]);
    expect(engine.progress).toBe(0);
    expect(seen.at(-1)).toBe(0);
    const mark = canvas.ops.length;
    feed(engine, 1, walk(2, 60), [6]);
    expect(canvas.ops.length).toBeGreaterThan(mark);
  });

  it("cancels its animation frames on destroy", () => {
    const { canvas, scraps, win } = mockStage();
    const engine = engineOn(canvas, { scrapsCanvas: asCanvas(scraps) });
    feed(engine, 1, walk(7, 100), [3]);
    expect(win.pendingFrames).toBe(1);
    engine.destroy();
    expect(win.pendingFrames).toBe(0);
    engine.addPoints(1, [0.1, 0.1]);
    engine.resize();
  });
});
