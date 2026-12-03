import { describe, expect, it } from "vitest";
import { emptyDraft, reducer } from "../../src/make/draft";
import { DRAFT_KEY, clearDraft, loadDraft, saveDraft, type DraftStorage } from "../../src/make/storage";
import { COUPONS, editing, gift } from "./fixtures";

function fakeStorage(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const broken: DraftStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("full");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

describe("draft storage", () => {
  it("round-trips a draft", () => {
    const storage = fakeStorage();
    const draft = editing({ rerollsUsed: 2, removed: { object: COUPONS, index: 1 } });
    saveDraft(storage, draft);
    expect(storage.data.has(DRAFT_KEY)).toBe(true);
    expect(loadDraft(storage)).toEqual(draft);
  });

  it("keeps a box that is mid-edit and not yet valid", () => {
    const storage = fakeStorage();
    const draft = editing({ gift: gift({ objects: [{ ...COUPONS, title: "", promises: ["", "", "", ""] }] }) });
    saveDraft(storage, draft);
    expect(loadDraft(storage)).toEqual(draft);
  });

  it("brings back an interrupted stream as dropped", () => {
    const storage = fakeStorage();
    saveDraft(storage, reducer(emptyDraft(), { type: "start-making" }));
    const loaded = loadDraft(storage);
    expect(loaded?.build?.status).toBe("error");
    expect(loaded?.build?.error?.code).toBe("dropped");
  });

  it("returns null for nothing, junk or the wrong shape", () => {
    const storage = fakeStorage();
    expect(loadDraft(storage)).toBeNull();
    storage.setItem(DRAFT_KEY, "{not json");
    expect(loadDraft(storage)).toBeNull();
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 2, stage: "edit" }));
    expect(loadDraft(storage)).toBeNull();
    storage.setItem(DRAFT_KEY, JSON.stringify({ ...editing(), stage: "dancing" }));
    expect(loadDraft(storage)).toBeNull();
  });

  it("copes with no storage, or storage that throws", () => {
    expect(loadDraft(null)).toBeNull();
    expect(() => saveDraft(null, emptyDraft())).not.toThrow();
    expect(loadDraft(broken)).toBeNull();
    expect(() => saveDraft(broken, emptyDraft())).not.toThrow();
    expect(() => clearDraft(broken)).not.toThrow();
  });

  it("clears the draft", () => {
    const storage = fakeStorage();
    saveDraft(storage, emptyDraft());
    clearDraft(storage);
    expect(loadDraft(storage)).toBeNull();
  });
});
