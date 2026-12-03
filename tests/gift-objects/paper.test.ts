import { describe, expect, it } from "vitest";
import { linkHost, safeHttpsUrl, signoffLines, tearDistance, tearProgress } from "../../src/gift/objects/logic/paper";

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
