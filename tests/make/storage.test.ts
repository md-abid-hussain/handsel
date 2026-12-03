import { describe, expect, it } from "vitest";
import { emptyDraft, reducer } from "../../src/make/draft";
import { DRAFT_KEY, clearDraft, loadDraft, saveDraft, type DraftStorage } from "../../src/make/storage";
import { TUNE, full, named } from "./fixtures";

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
  it("round-trips an empty draft and a full one, uploads included", () => {
    const storage = fakeStorage();
    for (const draft of [emptyDraft("Sam"), full({ step: "wrapping", openAt: "2027-01-05T09:30", spareTune: TUNE, usedAi: true, draftsUsed: 2 })]) {
      saveDraft(storage, draft);
      expect(storage.data.has(DRAFT_KEY)).toBe(true);
      expect(loadDraft(storage)).toEqual(draft);
    }
  });

  it("keeps a box that is mid-edit and not yet valid", () => {
    const storage = fakeStorage();
    const draft = named({ promises: ["only one", ""], to: "" });
    saveDraft(storage, draft);
    expect(loadDraft(storage)).toEqual(draft);
  });

  it("comes back without a draft that was being written", () => {
    const storage = fakeStorage();
    saveDraft(storage, reducer(named({ about: "My sister" }), { type: "start-draft", target: "letter" }));
    expect(loadDraft(storage)?.drafting).toBeNull();
  });

  it("ignores anything it does not recognise, including the old one-page draft", () => {
    const storage = fakeStorage();
    expect(loadDraft(storage)).toBeNull();
    storage.setItem(DRAFT_KEY, "not json");
    expect(loadDraft(storage)).toBeNull();
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, stage: "edit", inputs: { to: "", from: "", about: "" } }));
    expect(loadDraft(storage)).toBeNull();
    storage.setItem(DRAFT_KEY, JSON.stringify({ ...emptyDraft(), step: "nowhere" }));
    expect(loadDraft(storage)).toBeNull();
  });

  it("clears, and never throws when storage is missing or blocked", () => {
    const storage = fakeStorage();
    saveDraft(storage, emptyDraft());
    clearDraft(storage);
    expect(loadDraft(storage)).toBeNull();
    expect(loadDraft(null)).toBeNull();
    expect(loadDraft(broken)).toBeNull();
    expect(() => saveDraft(broken, emptyDraft())).not.toThrow();
    expect(() => saveDraft(null, emptyDraft())).not.toThrow();
    expect(() => clearDraft(broken)).not.toThrow();
  });
});
