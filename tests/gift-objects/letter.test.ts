import { describe, expect, it } from "vitest";
import { lineIndexes, lineStep, readKey, splitWords } from "../../src/gift/objects/logic/letter";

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
  it("is unhurried for a short letter and never slow for a long one", () => {
    expect(lineStep(1)).toBe(0);
    expect(lineStep(5)).toBe(120);
    expect(lineStep(26)).toBe(100);
    expect(lineStep(200)).toBe(45);
    // The whole of a long letter is down within about three seconds.
    expect(30 * lineStep(30)).toBeLessThanOrEqual(3000);
  });
});

describe("readKey", () => {
  it("is one key per letter", () => {
    expect(readKey("lettr01")).toBe("tear-here:read:lettr01");
    expect(readKey("a")).not.toBe(readKey("b"));
  });
});
