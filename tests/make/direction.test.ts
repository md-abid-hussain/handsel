import { describe, expect, it } from "vitest";
import { sideFacing, sideOf } from "../../src/make/direction";

const box = { left: 100, top: 100, width: 80, height: 40 };

describe("direction-aware pickers", () => {
  it("finds the edge a pointer crossed", () => {
    expect(sideOf(box, 101, 120)).toBe("left");
    expect(sideOf(box, 179, 120)).toBe("right");
    expect(sideOf(box, 140, 101)).toBe("top");
    expect(sideOf(box, 140, 139)).toBe("bottom");
  });

  it("judges by the box's shape, not raw distance", () => {
    // 30 px from the centre sideways is less of the way out than 15 px down on a wide, short box.
    expect(sideOf(box, 170, 136)).toBe("bottom");
    expect(sideOf(box, 178, 125)).toBe("right");
  });

  it("brings keyboard focus in from the option it left, and out towards the next", () => {
    expect(sideFacing(3, 2)).toBe("left");
    expect(sideFacing(1, 2)).toBe("right");
    expect(sideFacing(2, null)).toBe("bottom");
    expect(sideFacing(2, 2)).toBe("bottom");
  });
});
