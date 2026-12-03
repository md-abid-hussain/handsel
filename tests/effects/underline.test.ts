import { describe, expect, it } from "vitest";
import { findPhrase, mergeLines, underlinePaths } from "../../src/ui/effects/underline";

describe("findPhrase", () => {
  const body = "Thank you for being the calmest person I know. The Calmest, truly.";

  it("finds the first exact match", () => {
    expect(findPhrase(body, "the calmest")).toEqual({ start: 20, end: 31 });
  });

  it("ignores case when there is no exact match, and trims the phrase", () => {
    expect(findPhrase(body, "  THANK YOU ")).toEqual({ start: 0, end: 9 });
  });

  it("finds nothing for an empty, missing or absent phrase", () => {
    expect(findPhrase(body, "")).toBeNull();
    expect(findPhrase(body, "   ")).toBeNull();
    expect(findPhrase(body, undefined)).toBeNull();
    expect(findPhrase(body, "the loudest")).toBeNull();
  });
});

describe("mergeLines", () => {
  it("joins fragments on one line and keeps separate lines apart, top first", () => {
    const lines = mergeLines([
      { x: 120, y: 64, w: 80, h: 32 },
      { x: 20, y: 32, w: 60, h: 32 },
      { x: 80, y: 33, w: 40, h: 30 },
      { x: 0, y: 0, w: 0, h: 32 },
    ]);
    expect(lines).toEqual([
      { x: 20, y: 32, w: 100, h: 32 },
      { x: 120, y: 64, w: 80, h: 32 },
    ]);
  });
});

describe("underlinePaths", () => {
  it("draws out and back under the line, the same way every time", () => {
    const line = { x: 40, y: 100, w: 120, h: 30 };
    const [out, back] = underlinePaths(line, 0);
    expect(underlinePaths(line, 0)).toEqual([out, back]);
    expect(out.startsWith("M37 ")).toBe(true);
    expect(back.startsWith("M162 ")).toBe(true);
    // Both strokes end near the line's far side and stay close under the words.
    const numbers = (d: string) => d.replace(/[MC]/g, " ").trim().split(/\s+/).map(Number);
    const ys = [...numbers(out), ...numbers(back)].filter((_, i) => i % 2 === 1);
    const baseline = 100 + 30 * 0.84;
    for (const y of ys) expect(Math.abs(y - baseline)).toBeLessThan(5);
  });

  it("leans each line a little differently", () => {
    const line = { x: 0, y: 0, w: 100, h: 20 };
    expect(underlinePaths(line, 0)[0]).not.toBe(underlinePaths(line, 1)[0]);
  });
});
