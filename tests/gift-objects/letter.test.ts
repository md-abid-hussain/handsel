import { describe, expect, it } from "vitest";
import { lineIndexes, lineStep, readKey, splitWords, writingTime } from "../../src/gift/objects/logic/letter";

describe("splitWords", () => {
  it("keeps every character, marking which parts are words", () => {
    const text = "Dear Noor,\n\nThank  you.";
    const tokens = splitWords(text);
    expect(tokens.map((t) => t.text).join("")).toBe(text);
    expect(tokens.filter((t) => t.word).map((t) => t.text)).toEqual(["Dear", "Noor,", "Thank", "you."]);
    expect(tokens.filter((t) => !t.word).map((t) => t.text)).toEqual([" ", "\n\n", "  "]);
  });

  it("handles empty text and text that starts or ends with space", () => {
    expect(splitWords("")).toEqual([]);
    expect(splitWords(" hi ").map((t) => t.word)).toEqual([false, true, false]);
  });
});

describe("lineIndexes", () => {
  it("groups words by how far down the page they sit", () => {
    expect(lineIndexes([10, 10, 11, 42, 42, 74, 138])).toEqual([0, 0, 0, 1, 1, 2, 3]);
  });

  it("gives nothing for no words and line zero for one", () => {
    expect(lineIndexes([])).toEqual([]);
    expect(lineIndexes([0])).toEqual([0]);
  });
});

describe("lineStep", () => {
  it("is brisk for a short letter and quicker still for a long one", () => {
    expect(lineStep(1)).toBe(0);
    expect(lineStep(5)).toBe(110);
    expect(lineStep(14)).toBeLessThan(lineStep(5));
    expect(lineStep(200)).toBe(28);
  });

  it("has any letter written out within about a second and a half, two seconds at the most", () => {
    expect(writingTime(0)).toBe(0);
    expect(writingTime(1)).toBeLessThan(600);
    for (const lines of [3, 8, 14, 20, 30, 40]) expect(writingTime(lines)).toBeLessThanOrEqual(1600);
    // Longer than any 600-character letter gets, and still under two seconds.
    expect(writingTime(50)).toBeLessThanOrEqual(2000);
  });
});

describe("readKey", () => {
  it("is one key per letter", () => {
    expect(readKey("lettr01")).toBe("tear-here:read:lettr01");
    expect(readKey("a")).not.toBe(readKey("b"));
  });
});
