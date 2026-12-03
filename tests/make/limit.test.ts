import { describe, expect, it } from "vitest";
import { Gift } from "../../shared/gift";
import { PROMISES_TITLE, buildGift, emptyDraft, reducer } from "../../src/make/draft";
import { loadDraft, saveDraft, type DraftStorage } from "../../src/make/storage";
import { openLimitLine } from "../../src/make/copy";
import { full, named } from "./fixtures";

function fakeStorage(): DraftStorage {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe("who can open it", () => {
  it("is anyone with the link unless the giver says otherwise, and then sends no limit", () => {
    expect(emptyDraft().openLimit).toBeNull();
    expect(buildGift(full()).gift).not.toHaveProperty("openLimit");
  });

  it("sends the number chosen, and the gift it makes is valid", () => {
    const draft = reducer(full(), { type: "set-open-limit", limit: 2 });
    const { gift } = buildGift(draft);
    expect(gift.openLimit).toBe(2);
    expect(Gift.safeParse(gift).success).toBe(true);
    expect(buildGift(reducer(draft, { type: "set-open-limit", limit: null })).gift).not.toHaveProperty("openLimit");
  });

  it("refuses numbers outside the gift's limits", () => {
    const draft = named();
    expect(reducer(draft, { type: "set-open-limit", limit: 0 }).openLimit).toBeNull();
    expect(reducer(draft, { type: "set-open-limit", limit: 21 }).openLimit).toBeNull();
    expect(reducer(draft, { type: "set-open-limit", limit: 1.5 }).openLimit).toBeNull();
  });

  it("survives a reload, and an older saved draft without it loads as anyone", () => {
    const storage = fakeStorage();
    saveDraft(storage, reducer(named(), { type: "set-open-limit", limit: 5 }));
    expect(loadDraft(storage)?.openLimit).toBe(5);
    const old = { ...named() } as Record<string, unknown>;
    delete old.openLimit;
    storage.setItem("tear-here:make-draft", JSON.stringify(old));
    expect(loadDraft(storage)?.openLimit).toBeNull();
  });

  it("says it plainly", () => {
    expect(openLimitLine(1)).toBe("Only the first person who opens the link can see inside.");
    expect(openLimitLine(3)).toBe("Only the first 3 people who open the link can see inside.");
  });
});

describe("the promises' heading", () => {
  it("is the placeholder when left blank", () => {
    const { gift } = buildGift(named({ promises: ["One", "Two"], promisesTitle: "  " }));
    const coupons = gift.objects.find((o) => o.type === "coupons");
    expect(coupons && coupons.type === "coupons" && coupons.title).toBe(PROMISES_TITLE);
    expect(Gift.safeParse(gift).success).toBe(true);
  });
});
