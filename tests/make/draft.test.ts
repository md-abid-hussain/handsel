import { describe, expect, it } from "vitest";
import { GIFT_LIMITS, Gift, PAPER_IDS, SaveGiftRequest } from "../../shared/gift";
import {
  DRAFTS_MAX,
  STEPS,
  buildGift,
  canAddPhoto,
  canAddTicket,
  canDraft,
  emptyDraft,
  hasContents,
  isBlankTicket,
  newObjectId,
  parseLocalTime,
  reducer,
  replyDraft,
  ribbonClashes,
  ribbonFor,
  settleAfterLoad,
  stepAfter,
  stepBefore,
  stepNumber,
  toLocalTime,
  type Draft,
} from "../../src/make/draft";
import { KEY_A, KEY_B, KEY_V, TUNE, drafted, full, named, ticket } from "./fixtures";

describe("the steps", () => {
  it("run in order from the names to sending", () => {
    expect(STEPS[0]).toBe("who");
    expect(STEPS[STEPS.length - 1]).toBe("send");
    expect(stepNumber("photos")).toBe(3);
    expect(stepAfter("who")).toBe("letter");
    expect(stepAfter("send")).toBeNull();
    expect(stepBefore("who")).toBeNull();
    expect(stepBefore("send")).toBe("wrapping");
  });

  it("can be moved between freely", () => {
    const draft = reducer(named(), { type: "go", step: "wrapping" });
    expect(draft.step).toBe("wrapping");
    expect(reducer(draft, { type: "go", step: "wrapping" })).toBe(draft);
    expect(reducer(draft, { type: "go", step: "nowhere" as never })).toBe(draft);
  });
});

describe("text", () => {
  it("is kept within its limits", () => {
    const draft = reducer(emptyDraft(), { type: "text", field: "to", value: "x".repeat(60) });
    expect(draft.to).toHaveLength(GIFT_LIMITS.name);
    const letter = reducer(draft, { type: "letter", field: "body", value: "y".repeat(900) });
    expect(letter.letter.body).toHaveLength(GIFT_LIMITS.letterBody);
  });

  it("sets and clears the underlined words", () => {
    let draft = reducer(full(), { type: "set-underline", phrase: "  Dear   Noor " });
    expect(draft.letter.underline).toBe("Dear Noor");
    draft = reducer(draft, { type: "set-underline", phrase: null });
    expect(draft.letter.underline).toBe("");
    expect(reducer(draft, { type: "set-underline", phrase: "" })).toBe(draft);
  });
});

describe("photos", () => {
  it("are added by key, captioned, reordered and removed", () => {
    let draft = reducer(named(), { type: "add-photo", id: "p1", key: KEY_A });
    draft = reducer(draft, { type: "add-photo", id: "p2", key: KEY_B });
    draft = reducer(draft, { type: "photo-caption", id: "p2", value: "c".repeat(200) });
    expect(draft.photos[1]?.caption).toHaveLength(GIFT_LIMITS.photoCaption);
    draft = reducer(draft, { type: "move-photo", id: "p2", by: -1 });
    expect(draft.photos.map((p) => p.id)).toEqual(["p2", "p1"]);
    expect(reducer(draft, { type: "move-photo", id: "p2", by: -1 })).toBe(draft);
    draft = reducer(draft, { type: "remove-photo", id: "p2" });
    expect(draft.photos.map((p) => p.id)).toEqual(["p1"]);
  });

  it("refuse a bad key, a repeat, and a fifth", () => {
    const draft = reducer(named(), { type: "add-photo", id: "p1", key: KEY_A });
    expect(reducer(draft, { type: "add-photo", id: "p9", key: "short" })).toBe(draft);
    expect(reducer(draft, { type: "add-photo", id: "p9", key: KEY_A })).toBe(draft);
    let box = named();
    for (let i = 0; i < 6; i++) box = reducer(box, { type: "add-photo", id: `p${i}`, key: `${i}`.repeat(20) });
    expect(box.photos).toHaveLength(GIFT_LIMITS.photosMax);
    expect(canAddPhoto(box)).toBe(false);
    expect(canAddPhoto(named(), GIFT_LIMITS.photosMax)).toBe(false);
  });
});

describe("the voice note", () => {
  it("is set and removed", () => {
    let draft = reducer(named(), { type: "set-voice", voice: { key: KEY_V, seconds: 20 } });
    expect(draft.voice).toEqual({ key: KEY_V, seconds: 20 });
    draft = reducer(draft, { type: "set-voice", voice: null });
    expect(draft.voice).toBeNull();
  });

  it("refuses a recording under a second or with a bad key", () => {
    const draft = named();
    expect(reducer(draft, { type: "set-voice", voice: { key: KEY_V, seconds: 0.4 } })).toBe(draft);
    expect(reducer(draft, { type: "set-voice", voice: { key: "nope", seconds: 9 } })).toBe(draft);
  });
});

describe("promises", () => {
  it("stay between the fewest and the most", () => {
    let draft = named();
    expect(draft.promises).toHaveLength(GIFT_LIMITS.promisesMin);
    expect(reducer(draft, { type: "remove-promise", index: 0 })).toBe(draft);
    for (let i = 0; i < 5; i++) draft = reducer(draft, { type: "add-promise" });
    expect(draft.promises).toHaveLength(GIFT_LIMITS.promisesMax);
    draft = reducer(draft, { type: "promise", index: 1, value: "Line one\nline two" });
    expect(draft.promises[1]).toBe("Line one line two");
    draft = reducer(draft, { type: "remove-promise", index: 0 });
    expect(draft.promises[0]).toBe("Line one line two");
  });
});

describe("tickets", () => {
  it("are added up to the limit, edited, locked and removed", () => {
    let draft = reducer(named(), { type: "add-ticket", id: "tick1" });
    draft = reducer(draft, { type: "add-ticket", id: "tick2" });
    expect(canAddTicket(draft)).toBe(false);
    expect(reducer(draft, { type: "add-ticket", id: "tick3" })).toBe(draft);
    draft = reducer(draft, { type: "ticket", id: "tick1", field: "title", value: "Seats" });
    draft = reducer(draft, { type: "ticket-lock", id: "tick1", lock: "question" });
    expect(draft.tickets[0]).toMatchObject({ title: "Seats", lock: "question" });
    draft = reducer(draft, { type: "remove-ticket", id: "tick1" });
    expect(draft.tickets.map((t) => t.id)).toEqual(["tick2"]);
  });

  it("count as blank until something is typed", () => {
    expect(isBlankTicket(ticket("t1", { title: "", code: "" }))).toBe(true);
    expect(isBlankTicket(ticket("t1", { title: "", code: "X" }))).toBe(false);
  });
});

describe("wrapping", () => {
  it("remembers that the giver chose, but the table is not part of that", () => {
    let draft = reducer(named(), { type: "set-backdrop", backdrop: "oak" });
    expect(draft.wrapping.backdrop).toBe("oak");
    expect(draft.wrappingChosen).toBe(false);
    draft = reducer(draft, { type: "set-paper", paper: "dots" });
    expect(draft.wrappingChosen).toBe(true);
    expect(reducer(draft, { type: "set-backdrop", backdrop: "neon" as never })).toBe(draft);
  });

  it("keeps a drafted tune aside while a ready-made melody is tried", () => {
    let draft = named({ wrapping: { paper: "stars", ribbon: "navy", melody: "lullaby", tune: TUNE } });
    draft = reducer(draft, { type: "set-melody", melody: "wistful" });
    expect(draft.wrapping).toMatchObject({ melody: "wistful", tune: null });
    expect(draft.spareTune).toEqual(TUNE);
    draft = reducer(draft, { type: "set-melody", melody: "written" });
    expect(draft.wrapping.tune).toEqual(TUNE);
    expect(draft.spareTune).toBeNull();
    const plain = named();
    expect(reducer(plain, { type: "set-melody", melody: "written" })).toBe(plain);
    expect(reducer(plain, { type: "set-melody", melody: "lullaby" })).toBe(plain);
  });
});

describe("ribbon against paper", () => {
  it("knows when a ribbon is the colour of the paper's ground", () => {
    expect(ribbonClashes("dots", "marigold")).toBe(true);
    expect(ribbonClashes("stars", "navy")).toBe(true);
    expect(ribbonClashes("dots", "navy")).toBe(false);
    for (const paper of PAPER_IDS) expect(ribbonClashes(paper, ribbonFor(paper, "marigold"))).toBe(false);
    expect(ribbonFor("stripes", "blush")).toBe("blush");
  });

  it("moves a ribbon nobody picked when the paper changes under it", () => {
    const draft = reducer(named({ wrapping: { paper: "stars", ribbon: "marigold", melody: "lullaby", tune: null } }), { type: "set-paper", paper: "dots" });
    expect(draft.wrapping).toMatchObject({ paper: "dots", ribbon: "navy" });
  });

  it("leaves a ribbon the giver picked alone, clash or not", () => {
    let draft = reducer(named(), { type: "set-ribbon", ribbon: "marigold" });
    draft = reducer(draft, { type: "set-paper", paper: "dots" });
    expect(draft.wrapping).toMatchObject({ paper: "dots", ribbon: "marigold" });
    expect(draft.ribbonChosen).toBe(true);
  });

  it("fixes a clashing suggestion from a draft", () => {
    let draft = reducer(named({ about: "My sister" }), { type: "start-draft", target: "letter" });
    const gift = drafted({ wrapping: { paper: "dots", ribbon: "marigold", melody: "wistful", tune: null } });
    draft = reducer(draft, { type: "draft-event", event: { type: "done", gift, source: "model" } });
    expect(draft.wrapping).toMatchObject({ paper: "dots", ribbon: "navy" });
  });
});

describe("drafting", () => {
  const start = (draft: Draft, target: "letter" | "promises" = "letter") => reducer(draft, { type: "start-draft", target });

  it("writes the letter as it arrives, then fills in the letter, promises and wrapping", () => {
    let draft = start(named({ about: "My sister" }));
    draft = reducer(draft, { type: "draft-event", event: { type: "letter-delta", text: "Dear " } });
    draft = reducer(draft, { type: "draft-event", event: { type: "letter-delta", text: "Noor" } });
    expect(draft.drafting?.letter).toBe("Dear Noor");
    expect(reducer(draft, { type: "letter", field: "body", value: "mine" })).toBe(draft);
    draft = reducer(draft, { type: "draft-event", event: { type: "done", gift: drafted(), source: "model" } });
    expect(draft.drafting).toBeNull();
    expect(draft.letter).toEqual({ body: "Dear Noor,\n\nYou hum when you cook.", signoff: "Love, Sam", underline: "You hum" });
    expect(draft.promises).toEqual(["A slow breakfast", "An afternoon off", "The last slice"]);
    expect(draft.promisesTitle).toBe("Good any time");
    expect(draft.wrapping).toMatchObject({ paper: "dots", ribbon: "navy", melody: "wistful", tune: TUNE });
    expect(draft.usedAi).toBe(true);
    expect(draft.draftsUsed).toBe(1);
    expect(draft.letterBefore).toBeNull();
  });

  it("never overrides what the giver wrote or chose, and can put their letter back", () => {
    let draft = named({
      letter: { body: "My own words", signoff: "S", underline: "" },
      promises: ["Mine one", "Mine two"],
      promisesTitle: "Mine",
    });
    draft = reducer(draft, { type: "set-ribbon", ribbon: "blush" });
    draft = reducer(draft, { type: "set-backdrop", backdrop: "oak" });
    draft = start(draft);
    draft = reducer(draft, { type: "draft-event", event: { type: "done", gift: drafted(), source: "model" } });
    expect(draft.letter.body).toContain("You hum");
    expect(draft.promises).toEqual(["Mine one", "Mine two"]);
    expect(draft.wrapping).toMatchObject({ ribbon: "blush", paper: "confetti", backdrop: "oak" });
    expect(draft.letterBefore?.body).toBe("My own words");
    draft = reducer(draft, { type: "undo-draft" });
    expect(draft.letter.body).toBe("My own words");
    expect(draft.letterBefore).toBeNull();
  });

  it("drafts only the promises when only they were asked for", () => {
    let draft = named({ letter: { body: "My own words", signoff: "", underline: "" }, promises: ["Old", "Older"] });
    draft = start(draft, "promises");
    draft = reducer(draft, { type: "draft-event", event: { type: "letter-delta", text: "ignored" } });
    expect(draft.drafting?.letter).toBe("");
    draft = reducer(draft, { type: "draft-event", event: { type: "done", gift: drafted(), source: "template" } });
    expect(draft.letter.body).toBe("My own words");
    expect(draft.promises).toHaveLength(3);
  });

  it("keeps the giver's work when a draft fails or is stopped", () => {
    const mine = named({ letter: { body: "Mine", signoff: "", underline: "" } });
    let draft = start(mine);
    draft = reducer(draft, { type: "draft-event", event: { type: "error", code: "declined", message: "" } });
    expect(draft.drafting).toMatchObject({ status: "error", error: { code: "declined" } });
    expect(draft.letter.body).toBe("Mine");
    expect(draft.draftsUsed).toBe(0);
    draft = reducer(draft, { type: "dismiss-draft" });
    expect(draft.drafting).toBeNull();
    let dropped = reducer(start(mine), { type: "draft-failed", error: { code: "dropped", message: "" } });
    expect(dropped.drafting?.status).toBe("error");
    dropped = reducer(start(mine), { type: "stop-draft" });
    expect(dropped).toEqual(mine);
  });

  it("has a ceiling, and one draft at a time", () => {
    const running = start(named());
    expect(canDraft(running)).toBe(false);
    expect(start(running)).toBe(running);
    const spent = named({ draftsUsed: DRAFTS_MAX });
    expect(canDraft(spent)).toBe(false);
    expect(start(spent)).toBe(spent);
  });

  it("does not come back from a reload still running", () => {
    expect(settleAfterLoad(start(named())).drafting).toBeNull();
    const still = named();
    expect(settleAfterLoad(still)).toBe(still);
  });
});

describe("buildGift", () => {
  it("puts everything in the box in order, in the shape the server takes", () => {
    const { gift, answers } = buildGift(full());
    expect(gift.objects.map((o) => o.type)).toEqual(["letter", "photos", "voice", "coupons", "ticket", "ticket"]);
    expect(Gift.safeParse(gift).success).toBe(true);
    expect(SaveGiftRequest.safeParse({ gift, answers }).success).toBe(true);
    expect(gift.wrapping.backdrop).toBe("midnight");
    const coupons = gift.objects.find((o) => o.type === "coupons");
    expect(coupons?.type === "coupons" && coupons.promises).toEqual(["One breakfast", "A long walk"]);
  });

  it("keeps a ticket's answer beside the gift, never in it", () => {
    const { gift, answers } = buildGift(full());
    expect(answers).toEqual({ tick2: "Rosa's" });
    expect(JSON.stringify(gift)).not.toContain("Rosa");
    const locked = gift.objects.find((o) => o.id === "tick2");
    expect(locked?.type === "ticket" && locked.lock).toEqual({ kind: "question", question: "Our first coffee?" });
    const foil = gift.objects.find((o) => o.id === "tick1");
    expect(foil?.type === "ticket" && foil.lock).toEqual({ kind: "scratch" });
  });

  it("leaves out everything left empty", () => {
    const draft = named({ tickets: [ticket("tick1", { title: "", code: "" })], letter: { body: "  ", signoff: "x", underline: "" } });
    expect(buildGift(draft).gift.objects).toEqual([]);
    expect(buildGift(draft).gift).not.toHaveProperty("openAt");
  });

  it("turns the open-on time into a moment in UTC", () => {
    const { gift } = buildGift(full({ openAt: "2027-01-05T09:30" }));
    expect(gift.openAt).toBe(new Date("2027-01-05T09:30").toISOString());
    expect(Gift.safeParse(gift).success).toBe(true);
  });
});

describe("local times", () => {
  it("round-trip through the form a date-and-time field uses", () => {
    const moment = new Date(2027, 0, 5, 9, 30);
    expect(toLocalTime(moment)).toBe("2027-01-05T09:30");
    expect(parseLocalTime("2027-01-05T09:30")?.getTime()).toBe(moment.getTime());
    expect(parseLocalTime("")).toBeNull();
    expect(parseLocalTime("tomorrow")).toBeNull();
  });
});

describe("newObjectId", () => {
  it("fits the contract's id pattern", () => {
    for (let i = 0; i < 20; i++) expect(newObjectId()).toMatch(/^[a-z0-9]{4,12}$/);
  });
});

describe("a gift back", () => {
  it("starts a new box at step one with both names on the tag", () => {
    const draft = replyDraft(null, { to: "Sam", from: "Noor" });
    expect(draft).toEqual({ ...emptyDraft("Noor"), to: "Sam" });
    expect(draft.step).toBe("who");
    const edited = reducer(draft, { type: "text", field: "to", value: "Sammy" });
    expect(edited.to).toBe("Sammy");
  });

  it("keeps the names within the limit", () => {
    const draft = replyDraft(null, { to: `  ${"x".repeat(40)}  `, from: "Noor ".repeat(10) });
    expect(draft.to).toHaveLength(GIFT_LIMITS.name);
    expect(draft.from.length).toBeLessThanOrEqual(GIFT_LIMITS.name);
    expect(draft.from).toBe(draft.from.trim());
  });

  it("replaces an empty box, a box with only names, and a box already sent", () => {
    const names = { to: "Sam", from: "Noor" };
    expect(replyDraft(emptyDraft("Old"), names)).toMatchObject({ to: "Sam", from: "Noor" });
    expect(replyDraft(named({ step: "wrapping" }), names)).toMatchObject({ to: "Sam", from: "Noor", step: "who" });
    expect(replyDraft(full({ sentId: "abc123" }), names)).toMatchObject({ to: "Sam", from: "Noor", photos: [] });
  });

  it("leaves an unsent box with something in it exactly as it is", () => {
    const mine = full({ step: "photos" });
    expect(replyDraft(mine, { to: "Sam", from: "Noor" })).toBe(mine);
    expect(hasContents(mine)).toBe(true);
    expect(hasContents(named())).toBe(false);
    expect(hasContents(named({ promises: ["One", ""] }))).toBe(true);
  });
});

describe("the letter's draft button", () => {
  it("knows a letter was drafted only after a letter draft, not after typing or a promises draft", () => {
    let draft = reducer(named({ about: "My sister" }), { type: "letter", field: "body", value: "My own words" });
    expect(draft.letterDrafted).toBe(false);
    draft = reducer(draft, { type: "start-draft", target: "promises" });
    draft = reducer(draft, { type: "draft-event", event: { type: "done", gift: drafted(), source: "model" } });
    expect(draft.letterDrafted).toBe(false);
    draft = reducer(draft, { type: "start-draft", target: "letter" });
    draft = reducer(draft, { type: "draft-event", event: { type: "done", gift: drafted(), source: "model" } });
    expect(draft.letterDrafted).toBe(true);
    expect(draft.letterBefore?.body).toBe("My own words");
  });
});
