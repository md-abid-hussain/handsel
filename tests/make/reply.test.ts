import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startReplyGift } from "../../src/make/reply";
import { DRAFT_KEY, loadDraft, saveDraft, type DraftStorage } from "../../src/make/storage";
import { full } from "./fixtures";

function fakeStorage(): DraftStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe("startReplyGift", () => {
  let storage: DraftStorage;

  beforeEach(() => {
    storage = fakeStorage();
    vi.stubGlobal("window", { sessionStorage: storage });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("leaves a draft for /make to open: step one, both names on the tag", () => {
    startReplyGift({ to: "Sam", from: "Noor" });
    expect(storage.getItem(DRAFT_KEY)).toBeTruthy();
    expect(loadDraft(storage)).toMatchObject({ step: "who", to: "Sam", from: "Noor", sentId: null, photos: [] });
  });

  it("starts fresh after a box that was already sent", () => {
    saveDraft(storage, full({ sentId: "abc123", step: "send" }));
    startReplyGift({ to: "Sam", from: "Noor" });
    expect(loadDraft(storage)).toMatchObject({ step: "who", to: "Sam", from: "Noor", sentId: null, voice: null });
  });

  it("does not touch an unsent box that has something in it", () => {
    const mine = full({ step: "photos" });
    saveDraft(storage, mine);
    startReplyGift({ to: "Sam", from: "Noor" });
    expect(loadDraft(storage)).toEqual(mine);
  });

  it("does nothing, quietly, where there is no storage", () => {
    vi.stubGlobal("window", {
      get sessionStorage(): Storage {
        throw new Error("blocked");
      },
    });
    expect(() => startReplyGift({ to: "Sam", from: "Noor" })).not.toThrow();
  });
});
