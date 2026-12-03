import { describe, expect, it } from "vitest";
import {
  linkHost,
  namesSender,
  safeHttpsUrl,
  signoffLines,
  tearDistance,
  tearProgress,
} from "../../src/gift/objects/logic/paper";

describe("tearing a coupon", () => {
  it("needs a pull in proportion to the coupon, within sensible bounds", () => {
    expect(tearDistance(100)).toBe(72);
    expect(tearDistance(300)).toBeCloseTo(108);
    expect(tearDistance(2000)).toBe(140);
  });

  it("only tears when pulled to the right", () => {
    expect(tearProgress(-50, 300)).toBe(0);
    expect(tearProgress(0, 300)).toBe(0);
    expect(tearProgress(54, 300)).toBeCloseTo(0.5);
    expect(tearProgress(500, 300)).toBe(1);
  });
});

describe("ticket links", () => {
  it("keeps https links", () => {
    expect(safeHttpsUrl("https://example.com/redeem?c=1")).toBe("https://example.com/redeem?c=1");
    expect(safeHttpsUrl("  https://example.com  ")).toBe("https://example.com/");
  });

  it("drops anything that is not https", () => {
    expect(safeHttpsUrl("")).toBeNull();
    expect(safeHttpsUrl("http://example.com")).toBeNull();
    expect(safeHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpsUrl("data:text/html,hi")).toBeNull();
    expect(safeHttpsUrl("example.com")).toBeNull();
    expect(safeHttpsUrl("https://")).toBeNull();
  });

  it("shows a short host", () => {
    expect(linkHost("https://www.example.com/a/b")).toBe("example.com");
    expect(linkHost("not a url")).toBe("");
  });
});

describe("signoffLines", () => {
  it("adds the giver's name when the sign-off leaves it out", () => {
    expect(signoffLines("With love,", "Maya")).toEqual(["With love,", "Maya"]);
  });
  it("does not repeat a name the sign-off already has", () => {
    expect(signoffLines("Love, maya x", "Maya")).toEqual(["Love, maya x"]);
  });
  it("falls back to just the name", () => {
    expect(signoffLines("  ", "Maya")).toEqual(["Maya"]);
  });
});

describe("signoffLines: when the sign-off already names the sender", () => {
  it("keeps one line when the whole name is there", () => {
    expect(signoffLines("With love, Sam Lee", "Sam Lee")).toEqual(["With love, Sam Lee"]);
  });

  it("keeps one line when only the first name is there", () => {
    expect(signoffLines("Love, Sam", "Sam Lee")).toEqual(["Love, Sam"]);
    expect(signoffLines("Lots of love from Sam and the kids", "Sam Lee")).toEqual(["Lots of love from Sam and the kids"]);
  });

  it("ignores case", () => {
    expect(signoffLines("love, SAM x", "Sam Lee")).toEqual(["love, SAM x"]);
    expect(signoffLines("Yours, sam lee", "SAM LEE")).toEqual(["Yours, sam lee"]);
  });

  it("ignores accents", () => {
    expect(signoffLines("Love, Zoe", "Zoë Martin")).toEqual(["Love, Zoe"]);
    expect(signoffLines("Bisous, José", "jose")).toEqual(["Bisous, José"]);
  });

  it("treats punctuation round the name as a boundary", () => {
    expect(signoffLines("Love,Sam!", "Sam Lee")).toEqual(["Love,Sam!"]);
    expect(signoffLines("(Sam)", "Sam")).toEqual(["(Sam)"]);
    expect(signoffLines("Sam's family", "Sam")).toEqual(["Sam's family"]);
  });

  it("does not count a name inside a longer word", () => {
    expect(signoffLines("Love, Samantha's brother", "Sam")).toEqual(["Love, Samantha's brother", "Sam"]);
    expect(signoffLines("Samuel says hi", "Sam Lee")).toEqual(["Samuel says hi", "Sam Lee"]);
    expect(signoffLines("Love, Lee", "Sam Leeds")).toEqual(["Love, Lee", "Sam Leeds"]);
  });

  it("adds the name to a sign-off without one", () => {
    expect(signoffLines("Your brother", "Sam")).toEqual(["Your brother", "Sam"]);
    expect(signoffLines("Love,", "Sam Lee")).toEqual(["Love,", "Sam Lee"]);
  });

  it("does not let a one-letter initial count alone", () => {
    expect(signoffLines("A big hug", "A Lee")).toEqual(["A big hug", "A Lee"]);
    expect(signoffLines("Love, A Lee", "A Lee")).toEqual(["Love, A Lee"]);
  });

  it("gives just the name for an empty sign-off, and nothing when both are empty", () => {
    expect(signoffLines("", "Sam Lee")).toEqual(["Sam Lee"]);
    expect(signoffLines("   ", "   ")).toEqual([]);
  });

  it("gives just the sign-off for an empty name", () => {
    expect(signoffLines("Love,", "")).toEqual(["Love,"]);
    expect(signoffLines("Love,", "  ")).toEqual(["Love,"]);
  });

  it("works for names that are not in Latin letters", () => {
    expect(signoffLines("Люблю, Саша", "Саша Иванова")).toEqual(["Люблю, Саша"]);
    expect(signoffLines("Обнимаю, Сашенька", "Саша")).toEqual(["Обнимаю, Сашенька", "Саша"]);
    expect(signoffLines("Με αγάπη, Νίκος", "Νικος")).toEqual(["Με αγάπη, Νίκος"]);
    // Written without spaces, so the name is found anywhere in the line.
    expect(signoffLines("爱你的小明", "小明")).toEqual(["爱你的小明"]);
    expect(signoffLines("爱你的", "小明")).toEqual(["爱你的", "小明"]);
  });

  it("namesSender answers the same question directly", () => {
    expect(namesSender("Love, Sam", "Sam Lee")).toBe(true);
    expect(namesSender("Your brother", "Sam Lee")).toBe(false);
    expect(namesSender("", "Sam")).toBe(false);
    expect(namesSender("Love", "")).toBe(false);
  });
});
