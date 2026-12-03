import { describe, expect, it } from "vitest";
import { wrapLines } from "../../src/parcel3d/giftFaces";
import { fanWidth, itemAt } from "../../src/parcel3d/pose";

/** One unit per character, so widths are easy to reason about. */
const measure = (text: string) => text.length;

describe("wrapLines", () => {
  it("breaks words into lines no wider than the width", () => {
    expect(wrapLines(measure, "one two three four", 9, 5)).toEqual(["one two", "three", "four"]);
  });

  it("keeps paragraphs on lines of their own", () => {
    expect(wrapLines(measure, "Maya,\n\nSee you soon", 20, 5)).toEqual(["Maya,", "See you soon"]);
  });

  it("stops at the most lines and marks what was cut", () => {
    const lines = wrapLines(measure, "a b c d e f g h", 3, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]?.endsWith("…")).toBe(true);
  });

  it("puts a word longer than the width on a line of its own rather than losing it", () => {
    expect(wrapLines(measure, "extraordinarily long", 5, 3)).toEqual(["extraordinarily", "long"]);
  });

  it("returns nothing for nothing", () => {
    expect(wrapLines(measure, "", 10, 3)).toEqual([]);
  });
});

describe("the risen things", () => {
  it("fan out wider when there are more of them", () => {
    expect(fanWidth(3)).toBe(0.9);
    expect(fanWidth(6)).toBeGreaterThan(fanWidth(4));
  });

  it("spread from the first on the left to the last on the right", () => {
    const first = itemAt(1, 0, 0, 5, [0, 0.05, 0], 0);
    const last = itemAt(1, 0, 4, 5, [0, 0.05, 0], 0);
    expect(first.position[0]).toBeCloseTo(-fanWidth(5) / 2);
    expect(last.position[0]).toBeCloseTo(fanWidth(5) / 2);
  });
});
