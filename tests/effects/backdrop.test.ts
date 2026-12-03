import { describe, expect, it } from "vitest";
import { BACKDROP_IDS } from "../../shared/gift";
import { BACKDROP_NAME, DEFAULT_BACKDROP, applyBackdrop, backdropOrDefault, revealRadius } from "../../src/ui/effects/backdrop";

describe("backdrops", () => {
  it("names every backdrop in the contract", () => {
    for (const id of BACKDROP_IDS) expect(BACKDROP_NAME[id]).toBeTruthy();
  });

  it("falls back to evergreen for anything missing or unknown", () => {
    expect(DEFAULT_BACKDROP).toBe("evergreen");
    expect(backdropOrDefault(undefined)).toBe("evergreen");
    expect(backdropOrDefault(null)).toBe("evergreen");
    expect(backdropOrDefault("neon")).toBe("evergreen");
    expect(backdropOrDefault("oak")).toBe("oak");
  });

  it("does nothing where there is no page", () => {
    expect(() => applyBackdrop("midnight")).not.toThrow();
  });

  it("grows the reveal far enough to reach the furthest corner", () => {
    expect(revealRadius(0, 0, 300, 400)).toBeCloseTo(500);
    expect(revealRadius(300, 400, 300, 400)).toBeCloseTo(500);
    expect(revealRadius(150, 200, 300, 400)).toBeCloseTo(250);
    // Near one corner, the opposite corner decides.
    expect(revealRadius(10, 390, 300, 400)).toBeCloseTo(Math.hypot(290, 390));
  });
});
