import { describe, expect, it } from "vitest";
import { beatAt, beatOf, keepOpened, momentAt, spansOf } from "../../src/landing/story";
import { OPENED, WRAPPED, itemAt, lidAt, paperAt, ribbonAt } from "../../src/parcel3d/pose";

describe("pose placements", () => {
  it("leave the parcel as packed at 0", () => {
    const r = ribbonAt(0, 0.4);
    expect(r.bowScale).toEqual([1, 1, 1]);
    expect(r.strips).toBe(1);
    expect(r.visible).toBe(true);
    const p = paperAt(0);
    expect(p.topOpacity).toBe(1);
    expect(p.sides).toEqual([0, 0, 0, 0]);
    expect(lidAt(0, 0.4, 1.2).lid).toEqual([0, 0, 0]);
    const item = itemAt(0, 0, 0, 3, [0.1, 0.05, -0.2], 0.3);
    expect(item.position).toEqual([0.1, 0.05, -0.2]);
    expect(item.opacity).toBe(1);
  });

  it("finish opened at 1", () => {
    expect(ribbonAt(1, 0.4).visible).toBe(false);
    expect(ribbonAt(1, 0.4).strips).toBe(0);
    const p = paperAt(1);
    expect(p.topVisible).toBe(false);
    for (const side of p.sides) expect(side).toBeCloseTo(Math.PI / 2);
    expect(lidAt(1, 0.4, 1.2).glow).toBeCloseTo(1);
    expect(itemAt(1, 1, 2, 3, [0, 0, 0], 0).visible).toBe(false);
  });

  it("are the same going forwards and backwards", () => {
    expect(paperAt(0.37)).toEqual(paperAt(0.37));
    const a = lidAt(0.6, 0.4, 1.2);
    lidAt(0.9, 0.4, 1.2);
    expect(lidAt(0.6, 0.4, 1.2)).toEqual(a);
  });
});

describe("the story", () => {
  const spans = [400, 1600, 2400, 3200].map((c) => ({ start: c, end: c }));

  it("maps the middle of the screen to beats between section middles", () => {
    expect(beatAt(0, spans)).toBe(0);
    expect(beatAt(400, spans)).toBe(0);
    expect(beatAt(1000, spans)).toBeCloseTo(0.5);
    expect(beatAt(2000, spans)).toBeCloseTo(1.5);
    expect(beatAt(9000, spans)).toBe(3);
    expect(beatAt(100, [])).toBe(0);
  });

  it("holds a tall section's beat while it fills the screen", () => {
    const held = spansOf(
      [
        { top: 0, height: 800 },
        { top: 800, height: 3000 },
        { top: 3800, height: 800 },
      ],
      800,
    );
    expect(held[1]).toEqual({ start: 1200, end: 3400 });
    expect(beatAt(2000, held)).toBe(1);
    expect(beatAt(3300, held)).toBe(1);
    expect(beatAt(3800, held)).toBeCloseTo(1.5);
    expect(beatAt(800, held)).toBeCloseTo(0.5);
  });

  it("starts wrapped, is open inside, packed again, and wrapped at the end", () => {
    expect(momentAt(0, "wide").pose).toEqual(WRAPPED);
    expect(momentAt(beatOf("inside"), "wide").pose).toEqual(OPENED);
    expect(momentAt(beatOf("packed"), "narrow").pose).toEqual(WRAPPED);
    expect(momentAt(beatOf("reply"), "wide").pose).toEqual(OPENED);
    expect(momentAt(beatOf("close"), "wide").pose).toEqual(WRAPPED);
    expect(momentAt(99, "wide").pose).toEqual(WRAPPED);
  });

  it("is continuous: a small scroll makes a small change", () => {
    for (let b = 0; b < 8; b += 0.01) {
      const a = momentAt(b, "wide");
      const c = momentAt(b + 0.01, "wide");
      for (const key of ["ribbon", "paper", "lid", "items"] as const) {
        expect(Math.abs(a.pose[key] - c.pose[key])).toBeLessThan(0.2);
      }
      expect(Math.abs(a.frame.x - c.frame.x)).toBeLessThan(0.05);
    }
  });

  it("packs by running the opening backwards", () => {
    const opening = momentAt(0.5, "wide").pose;
    expect(opening.ribbon).toBeGreaterThan(0.9);
    const packing = momentAt(1.9, "wide").pose;
    expect(packing.items).toBe(0);
    expect(packing.lid).toBe(0);
    expect(packing.ribbon).toBeLessThan(1);
  });

  it("shows only each section's still state when stepped", () => {
    expect(momentAt(0.45, "wide", true).pose).toEqual(WRAPPED);
    expect(momentAt(0.55, "wide", true).pose).toEqual(OPENED);
    expect(momentAt(1.2, "narrow", true)).toEqual(momentAt(1, "narrow"));
  });

  it("keeps what the visitor opened until the story catches up", () => {
    const theirs = { ribbon: 1, paper: 1, lid: 1, items: 1, handoff: 1 };
    expect(keepOpened(WRAPPED, theirs, 0.2)).toEqual(OPENED);
    expect(keepOpened(WRAPPED, theirs, 1)).toEqual(WRAPPED);
    expect(keepOpened(WRAPPED, null, 0.2)).toEqual(WRAPPED);
  });
});

describe("the hero zone", () => {
  it("hands over to the story without a jump", async () => {
    const { HERO_ZONE, storyBeat } = await import("../../src/landing/useStory");
    expect(storyBeat(0)).toBe(0);
    expect(storyBeat(HERO_ZONE)).toBe(0);
    expect(storyBeat(1)).toBe(1);
    expect(storyBeat(0.999)).toBeCloseTo(1, 2);
    expect(storyBeat(3.4)).toBe(3.4);
  });
});

describe("screen size", () => {
  it("stands the parcel further off beside the words on a tablet held sideways, not on a laptop or phone", async () => {
    const { screenZoom } = await import("../../src/landing/story");
    expect(screenZoom("wide", 1024)).toBeGreaterThan(1);
    expect(screenZoom("wide", 1440)).toBe(1);
    expect(screenZoom("narrow", 768)).toBe(1);
    expect(momentAt(1, "wide", false, 1024).frame.zoom).toBeGreaterThan(momentAt(1, "wide", false, 1440).frame.zoom);
  });
});

describe("the order of packing and opening", () => {
  it("never wraps paper round an open box, nor ties a ribbon round loose paper, anywhere in the scroll", () => {
    for (const layout of ["wide", "narrow"] as const) {
      for (let b = 0; b <= 8; b += 0.005) {
        const { pose } = momentAt(b, layout);
        // Paper is round the box (not fully off) only once the lid is fully on.
        if (pose.paper < 1) expect(pose.lid, `lid at beat ${b.toFixed(3)}`).toBe(0);
        // The ribbon is on (not fully off) only once the paper is fully on.
        if (pose.ribbon < 1) expect(pose.paper, `paper at beat ${b.toFixed(3)}`).toBe(0);
      }
    }
  });
});
