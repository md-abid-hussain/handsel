import { describe, expect, it } from "vitest";
import { afterLoad, formatOpenAt, opensWhen } from "../../src/views/useGift";
import { GIFT } from "./fixtures";

const LOADED = { kind: "gift" as const, id: "abcdefghjk", gift: GIFT, createdAt: 1, state: { redeemed: {}, unlocked: [] } };

describe("afterLoad", () => {
  it("reads a 404 on first load as never there", () => {
    expect(afterLoad({ kind: "loading" }, { kind: "missing" })).toEqual({ kind: "missing" });
    expect(afterLoad({ kind: "failed" }, { kind: "missing" })).toEqual({ kind: "missing" });
  });

  it("reads a 404 after the gift was there as deleted", () => {
    expect(afterLoad(LOADED, { kind: "missing" })).toEqual({ kind: "deleted" });
    const locked = { kind: "locked" as const, id: "abcdefghjk", openAt: "2027-01-01T00:00:00Z", to: "A", from: "B", wrapping: GIFT.wrapping };
    expect(afterLoad(locked, { kind: "missing" })).toEqual({ kind: "deleted" });
  });

  it("passes anything else through", () => {
    expect(afterLoad({ kind: "loading" }, LOADED)).toEqual(LOADED);
    expect(afterLoad(LOADED, { kind: "failed" })).toEqual({ kind: "failed" });
  });
});

describe("when it opens", () => {
  const now = new Date(2026, 11, 3, 10, 0);
  it("says today and tomorrow when it is that close", () => {
    expect(formatOpenAt(new Date(2026, 11, 3, 15, 56).toISOString(), now)).toMatch(/^today at /);
    expect(formatOpenAt(new Date(2026, 11, 4, 9, 0).toISOString(), now)).toMatch(/^tomorrow at /);
    expect(opensWhen(new Date(2026, 11, 3, 15, 56).toISOString(), now)).toMatch(/^today at /);
  });

  it("names the day further off, with 'on' to follow 'opens'", () => {
    expect(formatOpenAt(new Date(2026, 11, 25, 9, 0).toISOString(), now)).not.toMatch(/^(today|tomorrow)/);
    expect(opensWhen(new Date(2026, 11, 25, 9, 0).toISOString(), now)).toMatch(/^on /);
    expect(opensWhen("nonsense", now)).toBe("a later date");
  });
});
