import { describe, expect, it } from "vitest";
import { Gift, type Wrapping } from "../../shared/gift";
import { reducer, type Draft } from "../../src/make/draft";
import { loadDraft, saveDraft, type DraftStorage } from "../../src/make/storage";
import { cleanGift, giftErrors, pickedPhrase } from "../../src/make/validate";
import { LETTER, TUNE, WRAPPING, editing, gift } from "./fixtures";

function fakeStorage(): DraftStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const withTune = (overrides: Partial<Draft> = {}) => editing({ gift: gift({ wrapping: { ...WRAPPING, tune: TUNE } }), ...overrides });

describe("choosing the table", () => {
  it("saves the backdrop with the gift's wrapping", () => {
    const next = reducer(editing(), { type: "set-backdrop", backdrop: "midnight" });
    expect(next.gift?.wrapping.backdrop).toBe("midnight");
    expect(cleanGift(next.gift!)?.wrapping.backdrop).toBe("midnight");
  });

  it("ignores a backdrop that does not exist", () => {
    const draft = editing();
    expect(reducer(draft, { type: "set-backdrop", backdrop: "neon" as never })).toBe(draft);
  });

  it("keeps the backdrop when the paper and ribbon are chosen again", () => {
    let draft = reducer(editing(), { type: "set-backdrop", backdrop: "oak" });
    draft = reducer(draft, { type: "start-reroll", target: "wrapping" });
    const fresh: Wrapping = { paper: "dots", ribbon: "navy", melody: "bouncy", tune: null };
    draft = reducer(draft, { type: "reroll-event", event: { type: "wrapping", wrapping: fresh } });
    expect(draft.gift?.wrapping).toMatchObject({ paper: "dots", ribbon: "navy", backdrop: "oak", melody: "lullaby" });
  });

  it("survives a reload", () => {
    const storage = fakeStorage();
    const draft = reducer(editing(), { type: "set-backdrop", backdrop: "cranberry" });
    saveDraft(storage, draft);
    expect(loadDraft(storage)?.gift?.wrapping.backdrop).toBe("cranberry");
  });
});

describe("choosing the tune", () => {
  it("switches to a ready-made melody and keeps the written tune aside", () => {
    const next = reducer(withTune(), { type: "set-melody", melody: "wistful" });
    expect(next.gift?.wrapping).toMatchObject({ melody: "wistful", tune: null });
    expect(next.spareTune).toEqual(TUNE);
  });

  it("goes back to the written tune", () => {
    let draft = reducer(withTune(), { type: "set-melody", melody: "wistful" });
    draft = reducer(draft, { type: "set-melody", melody: "bouncy" });
    expect(draft.spareTune).toEqual(TUNE);
    draft = reducer(draft, { type: "set-melody", melody: "written" });
    expect(draft.gift?.wrapping.tune).toEqual(TUNE);
    expect(draft.gift?.wrapping.melody).toBe("bouncy");
    expect(draft.spareTune).toBeNull();
  });

  it("does nothing when there is no written tune to go back to, or nothing changes", () => {
    const draft = editing();
    expect(reducer(draft, { type: "set-melody", melody: "written" })).toBe(draft);
    expect(reducer(draft, { type: "set-melody", melody: "lullaby" })).toBe(draft);
    expect(reducer(draft, { type: "set-melody", melody: "polka" as never })).toBe(draft);
  });

  it("drops the tune kept aside when a new one is written", () => {
    let draft = reducer(withTune(), { type: "set-melody", melody: "wistful" });
    draft = reducer(draft, { type: "start-reroll", target: "tune" });
    const fresh: Wrapping = { ...WRAPPING, tune: { ...TUNE, bpm: 120 } };
    draft = reducer(draft, { type: "reroll-event", event: { type: "wrapping", wrapping: fresh } });
    expect(draft.gift?.wrapping.tune?.bpm).toBe(120);
    expect(draft.spareTune).toBeNull();
  });

  it("keeps the tune aside across a reload", () => {
    const storage = fakeStorage();
    const draft = reducer(withTune(), { type: "set-melody", melody: "skipping" });
    saveDraft(storage, draft);
    expect(loadDraft(storage)).toEqual(draft);
  });
});

describe("underlining words in the letter", () => {
  it("sets, replaces and clears the phrase", () => {
    let draft = reducer(editing(), { type: "set-underline", id: LETTER.id, phrase: "  Thank   you " });
    const letter = () => draft.gift?.objects.find((o) => o.type === "letter");
    expect(letter()).toMatchObject({ underline: "Thank you" });
    expect(giftErrors(draft.gift!)).toEqual({});
    draft = reducer(draft, { type: "set-underline", id: LETTER.id, phrase: "Dear Noor" });
    expect(letter()).toMatchObject({ underline: "Dear Noor" });
    draft = reducer(draft, { type: "set-underline", id: LETTER.id, phrase: null });
    expect(letter()).not.toHaveProperty("underline");
    expect(Gift.safeParse(draft.gift).success).toBe(true);
  });

  it("keeps the phrase within the limit", () => {
    const draft = reducer(editing(), { type: "set-underline", id: LETTER.id, phrase: "x".repeat(80) });
    const letter = draft.gift?.objects.find((o) => o.type === "letter");
    expect(letter?.type === "letter" && letter.underline?.length).toBe(48);
  });

  it("only applies to letters, and changes nothing when nothing changes", () => {
    const draft = editing();
    expect(reducer(draft, { type: "set-underline", id: "coupons1", phrase: "One breakfast" })).toBe(draft);
    expect(reducer(draft, { type: "set-underline", id: LETTER.id, phrase: "" })).toBe(draft);
  });

  it("survives a reload", () => {
    const storage = fakeStorage();
    const draft = reducer(editing(), { type: "set-underline", id: LETTER.id, phrase: "Thank you" });
    saveDraft(storage, draft);
    expect(loadDraft(storage)).toEqual(draft);
  });

  it("reads a selection as a phrase that could be underlined", () => {
    const body = "Dear Noor,\n\nThank you for everything, and I mean absolutely every single last bit of it.";
    expect(pickedPhrase(body, 12, 21)).toEqual({ ok: true, phrase: "Thank you" });
    expect(pickedPhrase(body, 21, 12)).toEqual({ ok: true, phrase: "Thank you" });
    expect(pickedPhrase(body, 5, 5)).toEqual({ ok: false, why: "none" });
    expect(pickedPhrase(body, 5, 6)).toEqual({ ok: false, why: "none" });
    expect(pickedPhrase(body, 0, 20)).toEqual({ ok: false, why: "lines" });
    expect(pickedPhrase(body, 12, body.length)).toEqual({ ok: false, why: "long" });
  });
});
