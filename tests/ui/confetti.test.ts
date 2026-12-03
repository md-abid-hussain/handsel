import { describe, expect, it } from "vitest";
import { RIBBONS } from "../../shared/gift";
import { REACTIONS } from "../../shared/protocol";
import { lookOf } from "../../src/gift/wrapping";
import { alphaOf, OPENING_SECONDS, openingPalette, openingPieces, reactionPieces, settle, step, type Piece } from "../../src/ui/confetti";

/** A repeatable stand-in for Math.random. */
function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function run(pieces: Piece[], seconds: number, dt = 1 / 60) {
  for (let t = 0; t < seconds; t += dt) for (const p of pieces) step(p, dt);
}

const AT = { x: 500, y: 300, width: 240 };

describe("openingPalette", () => {
  it("is the gift's own ribbon and paper, the ribbon most of all", () => {
    const look = lookOf({ paper: "stars", ribbon: "blush" });
    const palette = openingPalette(look);
    expect(new Set(palette)).toEqual(new Set([RIBBONS.blush, ...look.paper.inks, look.paper.base]));
    const count = (c: string) => palette.filter((x) => x === c).length;
    expect(count(RIBBONS.blush)).toBeGreaterThan(count(look.paper.base));
  });

  it("does not repeat a colour the ribbon and paper share", () => {
    const look = lookOf({ paper: "dots", ribbon: "marigold" });
    expect(look.paper.base.toLowerCase()).toBe(RIBBONS.marigold.toLowerCase());
    expect(openingPalette(look).filter((c) => c.toLowerCase() === RIBBONS.marigold.toLowerCase())).toHaveLength(3);
  });
});

describe("openingPieces", () => {
  const colors = ["#111111", "#222222"];

  it("throws from the rim, out to both sides, never from the middle", () => {
    const pieces = openingPieces({ ...AT, colors, gentle: false }, seeded());
    expect(pieces.length).toBeGreaterThan(40);
    for (const p of pieces) {
      const off = p.x - AT.x;
      expect(Math.abs(off)).toBeGreaterThanOrEqual(AT.width * 0.3 - 0.001);
      // Thrown upwards and away from the middle.
      expect(p.vy).toBeLessThan(0);
      expect(Math.sign(p.vx)).toBe(Math.sign(off));
      expect(colors).toContain(p.color);
    }
    expect(pieces.some((p) => p.x < AT.x)).toBe(true);
    expect(pieces.some((p) => p.x > AT.x)).toBe(true);
  });

  it("is all gone within its time, waiting included", () => {
    const pieces = openingPieces({ ...AT, colors, gentle: false }, seeded(3));
    for (const p of pieces) expect(p.life - p.age).toBeLessThanOrEqual(OPENING_SECONDS + 1e-9);
    run(pieces, OPENING_SECONDS + 0.05);
    expect(pieces.every((p) => alphaOf(p) === 0)).toBe(true);
  });

  it("throws fewer on a small screen", () => {
    const big = openingPieces({ ...AT, colors, gentle: false }, seeded());
    const small = openingPieces({ ...AT, colors, gentle: false, small: true }, seeded());
    expect(small.length).toBeLessThan(big.length);
  });

  it("keeps the throw on screen when the box nearly fills it", () => {
    const edges: [number, number] = [0, 375];
    const pieces = openingPieces({ x: 187, y: 300, width: 300, colors, gentle: false, edges }, seeded(11));
    run(pieces, 1.2);
    const lost = pieces.filter((p) => p.x < edges[0] - 40 || p.x > edges[1] + 40);
    expect(lost.length / pieces.length).toBeLessThan(0.1);
  });

  it("under reduced motion, only a few still flakes by the rim that fade in and out", () => {
    const pieces = openingPieces({ ...AT, colors, gentle: true }, seeded());
    expect(pieces.length).toBeLessThanOrEqual(20);
    for (const p of pieces) {
      expect(p.spin).toBe(0);
      expect(p.gravity).toBe(0);
      expect(Math.abs(p.vx)).toBe(0);
      expect(p.vy).toBeLessThan(AT.width * 0.1);
      // Above the rim: the things on the table lie below the box.
      expect(p.y).toBeLessThanOrEqual(AT.y);
      expect(p.fadeIn).toBeGreaterThan(0);
    }
    const before = pieces.map((p) => ({ x: p.x, y: p.y }));
    run(pieces, 1.6);
    pieces.forEach((p, i) => {
      expect(Math.hypot(p.x - before[i]!.x, p.y - before[i]!.y)).toBeLessThan(AT.width * 0.15);
      expect(alphaOf(p)).toBe(0);
    });
  });
});

describe("step and alphaOf", () => {
  it("leaves a piece where it is, unseen, until its turn", () => {
    const [p] = openingPieces({ ...AT, colors: ["#000"], gentle: false }, () => 0.9);
    p!.age = -0.2;
    const { x, y } = p!;
    step(p!, 0.1);
    expect(p!.x).toBe(x);
    expect(p!.y).toBe(y);
    expect(alphaOf(p!)).toBe(0);
    step(p!, 0.15);
    expect(p!.y).not.toBe(y);
    expect(alphaOf(p!)).toBeGreaterThan(0);
  });
});

describe("settle", () => {
  it("drops pieces not yet thrown and ends the rest within the time given", () => {
    const pieces = openingPieces({ ...AT, colors: ["#000"], gentle: false }, seeded(5));
    run(pieces, 0.05);
    const waiting = pieces.filter((p) => p.age <= 0).length;
    expect(waiting).toBeGreaterThan(0);
    const kept = settle(pieces, 0.3);
    expect(kept.length).toBe(pieces.length - waiting);
    run(kept, 0.31);
    expect(kept.every((p) => alphaOf(p) === 0)).toBe(true);
  });
});

describe("reactionPieces", () => {
  it("throws a handful for each reaction", () => {
    for (const kind of REACTIONS) {
      const pieces = reactionPieces(kind, 800, 600, 400, 500, seeded());
      expect(pieces.length).toBeGreaterThan(10);
    }
  });
});
