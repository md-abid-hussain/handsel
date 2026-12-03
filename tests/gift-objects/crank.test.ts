import { describe, expect, it } from "vitest";
import {
  CRANK_DISTANCE_PER_TURN,
  angleDelta,
  crankDistance,
  createThrottle,
  holdTurnsPerSecond,
  pointerAngle,
  wrapDegrees,
} from "../../src/gift/objects/logic/crank";

describe("pointerAngle", () => {
  it("measures clockwise on screen, from the right", () => {
    expect(pointerAngle(10, 0, 0, 0)).toBeCloseTo(0);
    expect(pointerAngle(0, 10, 0, 0)).toBeCloseTo(90);
    expect(pointerAngle(0, -10, 0, 0)).toBeCloseTo(-90);
    expect(Math.abs(pointerAngle(-10, 0, 0, 0))).toBeCloseTo(180);
  });
});

describe("angleDelta", () => {
  it("is the plain difference for small turns", () => {
    expect(angleDelta(10, 30)).toBeCloseTo(20);
    expect(angleDelta(30, 10)).toBeCloseTo(-20);
  });

  it("wraps clockwise across +180 to -180", () => {
    expect(angleDelta(170, -170)).toBeCloseTo(20);
    expect(angleDelta(179, -179)).toBeCloseTo(2);
  });

  it("wraps anticlockwise across -180 to +180", () => {
    expect(angleDelta(-170, 170)).toBeCloseTo(-20);
    expect(angleDelta(-179.5, 179.5)).toBeCloseTo(-1);
  });

  it("always takes the short way round", () => {
    for (let prev = -180; prev <= 180; prev += 15) {
      for (let next = -180; next <= 180; next += 15) {
        const d = angleDelta(prev, next);
        expect(d).toBeGreaterThan(-180);
        expect(d).toBeLessThanOrEqual(180);
        expect(wrapDegrees(prev + d)).toBeCloseTo(wrapDegrees(next));
      }
    }
  });
});

describe("crankDistance", () => {
  it("plays one turn's distance for a full turn, in steps", () => {
    let total = 0;
    let angle = 0;
    for (let i = 0; i < 36; i++) {
      const next = wrapDegrees(angle + 10) - 180; // passes through the ±180 seam
      total += crankDistance(angleDelta(angle - 180, next));
      angle += 10;
    }
    expect(total).toBeCloseTo(CRANK_DISTANCE_PER_TURN);
  });

  it("is proportional to the angle and the same either way round", () => {
    expect(crankDistance(90)).toBeCloseTo(CRANK_DISTANCE_PER_TURN / 4);
    expect(crankDistance(-90)).toBeCloseTo(CRANK_DISTANCE_PER_TURN / 4);
    expect(crankDistance(angleDelta(170, -170))).toBeCloseTo((20 / 360) * CRANK_DISTANCE_PER_TURN);
  });

  it("ignores nonsense", () => {
    expect(crankDistance(Number.NaN)).toBe(0);
    expect(crankDistance(Number.POSITIVE_INFINITY)).toBe(0);
    expect(crankDistance(0)).toBe(0);
  });
});

describe("holdTurnsPerSecond", () => {
  it("turns fast enough to play at the tune's tempo", () => {
    const beatDistance = 0.07;
    const turns = holdTurnsPerSecond(120, beatDistance);
    // 120 bpm is 2 beats a second.
    expect(turns * CRANK_DISTANCE_PER_TURN).toBeCloseTo(2 * beatDistance);
    expect(holdTurnsPerSecond(0, beatDistance)).toBe(0);
  });
});

describe("createThrottle", () => {
  it("lets one call through per interval", () => {
    const gate = createThrottle(1000);
    expect(gate(0)).toBe(true);
    expect(gate(400)).toBe(false);
    expect(gate(999)).toBe(false);
    expect(gate(1000)).toBe(true);
    expect(gate(1500)).toBe(false);
    expect(gate(2100)).toBe(true);
  });
});
