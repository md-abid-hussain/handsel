import { describe, expect, it } from "vitest";
import { ClientMessage, LIMITS } from "../../shared/protocol.ts";
import { sanitizePoints, splitChunks, TearBatcher } from "../../src/live/tear-batcher.ts";

const coords = (n: number, v = 0.5) => Array.from({ length: n }, () => v);

describe("sanitizePoints", () => {
  it("keeps whole finite pairs, clamped and rounded", () => {
    expect(sanitizePoints([0.123456, -1, 2, 0.5, Number.NaN, 0.3, 0.9])).toEqual([0.1235, 0, 1, 0.5]);
  });

  it("keeps a full message under the server's byte limit", () => {
    const pts = sanitizePoints(Array.from({ length: LIMITS.maxCoordsPerTear }, () => Math.random() * 0.9999));
    const frame = JSON.stringify({ t: "tear", s: 1_000_000, pts });
    expect(new TextEncoder().encode(frame).length).toBeLessThan(LIMITS.maxMessageBytes);
    expect(ClientMessage.safeParse(JSON.parse(frame)).success).toBe(true);
  });
});

describe("splitChunks", () => {
  it("splits into messages of at most maxCoordsPerTear, in order", () => {
    const pts = Array.from({ length: 1100 }, (_, i) => (i % 100) / 100);
    const out = splitChunks([{ s: 1, pts }, { s: 2, pts: [0.1, 0.2] }]);
    expect(out.map((c) => [c.s, c.pts.length])).toEqual([
      [1, 512],
      [1, 512],
      [1, 76],
      [2, 2],
    ]);
    expect(out.slice(0, 3).flatMap((c) => c.pts)).toEqual(pts);
  });

  it("keeps pairs together when the limit is odd", () => {
    const out = splitChunks([{ s: 0, pts: coords(10) }], 5);
    expect(out.map((c) => c.pts.length)).toEqual([4, 4, 2]);
  });
});

describe("TearBatcher", () => {
  it("merges points of the same stroke and starts a new entry per stroke", () => {
    const b = new TearBatcher();
    b.push(1, [0.1, 0.1]);
    b.push(1, [0.2, 0.2]);
    expect(b.isNewStroke(1)).toBe(false);
    expect(b.isNewStroke(2)).toBe(true);
    b.push(2, [0.3, 0.3]);
    expect(b.peek()).toEqual([
      { s: 1, pts: [0.1, 0.1, 0.2, 0.2] },
      { s: 2, pts: [0.3, 0.3] },
    ]);
    expect(b.size).toBe(6);
  });

  it("drains split messages and empties", () => {
    const b = new TearBatcher();
    b.push(0, coords(600));
    expect(b.drain().map((c) => c.pts.length)).toEqual([512, 88]);
    expect(b.size).toBe(0);
    expect(b.drain()).toEqual([]);
  });

  it("ignores pushes with no usable points", () => {
    const b = new TearBatcher();
    b.push(0, [0.5]);
    b.push(0, [Number.NaN, 0.1]);
    expect(b.size).toBe(0);
    expect(b.isNewStroke(5)).toBe(false);
  });

  it("keeps only the most recent coordinates when over its bound", () => {
    const b = new TearBatcher(8);
    b.push(1, [0.01, 0.01, 0.02, 0.02, 0.03, 0.03]);
    b.push(2, [0.04, 0.04, 0.05, 0.05]);
    expect(b.size).toBe(8);
    expect(b.peek()).toEqual([
      { s: 1, pts: [0.02, 0.02, 0.03, 0.03] },
      { s: 2, pts: [0.04, 0.04, 0.05, 0.05] },
    ]);
    b.push(2, [0.06, 0.06, 0.07, 0.07, 0.08, 0.08]);
    expect(b.peek()).toEqual([{ s: 2, pts: [0.05, 0.05, 0.06, 0.06, 0.07, 0.07, 0.08, 0.08] }]);
  });
});
