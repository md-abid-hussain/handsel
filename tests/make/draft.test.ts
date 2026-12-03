import { describe, expect, it } from "vitest";
import { GIFT_LIMITS, type GenerateEvent, type GiftObject } from "../../shared/gift";
import {
  canAddTicket,
  canReroll,
  emptyDraft,
  newObjectId,
  reducer,
  rerollsLeft,
  settleAfterLoad,
  type Action,
  type Draft,
} from "../../src/make/draft";
import { COUPONS, LETTER, MUSICBOX, TUNE, WRAPPING, editing, gift, ticket } from "./fixtures";

function run(state: Draft, actions: Action[]): Draft {
  return actions.reduce(reducer, state);
}

const buildEvent = (event: GenerateEvent): Action => ({ type: "build-event", event });
const rerollEvent = (event: GenerateEvent): Action => ({ type: "reroll-event", event });

function objectOf<T extends GiftObject["type"]>(draft: Draft, type: T): Extract<GiftObject, { type: T }> {
  const found = draft.gift?.objects.find((o) => o.type === type);
  if (!found) throw new Error(`no ${type}`);
  return found as Extract<GiftObject, { type: T }>;
}

describe("making a box", () => {
  const started = (): Draft =>
    run(emptyDraft(), [
      { type: "input", field: "to", value: "Noor" },
      { type: "input", field: "from", value: "Sam" },
      { type: "input", field: "about", value: "My sister." },
      { type: "start-making" },
    ]);

  it("applies every event type in order", () => {
    const tuned = { ...WRAPPING, tune: TUNE };
    const done = gift({ wrapping: tuned });
    const draft = run(started(), [
      buildEvent({ type: "step", step: "wrapping", status: "started" }),
      buildEvent({ type: "wrapping", wrapping: WRAPPING }),
      buildEvent({ type: "step", step: "wrapping", status: "done" }),
      buildEvent({ type: "step", step: "letter", status: "started" }),
      buildEvent({ type: "letter-delta", text: "Dear " }),
      buildEvent({ type: "letter-delta", text: "Noor," }),
      buildEvent({ type: "object", object: LETTER }),
      buildEvent({ type: "step", step: "letter", status: "done" }),
      buildEvent({ type: "object", object: COUPONS }),
      buildEvent({ type: "wrapping", wrapping: tuned }),
      buildEvent({ type: "object", object: MUSICBOX }),
    ]);
    expect(draft.stage).toBe("making");
    expect(draft.build?.steps).toEqual({ wrapping: "done", letter: "done", coupons: "waiting", tune: "waiting" });
    expect(draft.build?.letter).toBe("Dear Noor,");
    expect(draft.build?.wrapping).toEqual(tuned);
    expect(draft.build?.objects.map((o) => o.id)).toEqual(["letter1", "coupons1", "musicbox1"]);
    expect(draft.gift).toBeNull();

    const finished = reducer(draft, buildEvent({ type: "done", gift: done, source: "model" }));
    expect(finished.build?.status).toBe("done");
    expect(finished.build?.source).toBe("model");
    expect(finished.gift).toEqual(done);
    expect(finished.rerollsUsed).toBe(0);
  });

  it("replaces an object that arrives again with the same id", () => {
    const changed = { ...LETTER, body: "A new letter" };
    const draft = run(started(), [buildEvent({ type: "object", object: LETTER }), buildEvent({ type: "object", object: changed })]);
    expect(draft.build?.objects).toEqual([changed]);
  });

  it("records an error from the server", () => {
    const draft = reducer(started(), buildEvent({ type: "error", code: "rate_limited", message: "Slow down" }));
    expect(draft.build?.status).toBe("error");
    expect(draft.build?.error).toEqual({ code: "rate_limited", message: "Slow down" });
  });

  it("records a dropped connection", () => {
    const draft = reducer(started(), { type: "build-failed", error: { code: "dropped", message: "" } });
    expect(draft.build?.status).toBe("error");
    expect(draft.build?.error?.code).toBe("dropped");
  });

  it("ignores events once stopped, and keeps the earlier box", () => {
    const before = editing({ stage: "describe" });
    const stopped = run(before, [{ type: "start-making" }, { type: "stop-making" }]);
    expect(stopped.build?.status).toBe("stopped");
    const later = run(stopped, [
      buildEvent({ type: "letter-delta", text: "late" }),
      buildEvent({ type: "done", gift: gift({ to: "Someone else" }), source: "model" }),
    ]);
    expect(later.build?.letter).toBe("");
    expect(later.gift).toEqual(before.gift);
  });

  it("stops the build when the giver leaves the making stage", () => {
    const draft = reducer(started(), { type: "go", stage: "describe" });
    expect(draft.stage).toBe("describe");
    expect(draft.build?.status).toBe("stopped");
  });

  it("a new box resets fresh versions, undo and the sent link", () => {
    const old = editing({ rerollsUsed: 4, sentId: "abcdefghjk", removed: { object: MUSICBOX, index: 2 } });
    const draft = run(old, [{ type: "start-making" }, buildEvent({ type: "done", gift: gift({ to: "Dad" }), source: "template" })]);
    expect(draft.rerollsUsed).toBe(0);
    expect(draft.removed).toBeNull();
    expect(draft.sentId).toBeNull();
    expect(draft.inputs.to).toBe("Dad");
  });
});

describe("inputs and stages", () => {
  it("truncates inputs to their limits", () => {
    const draft = run(emptyDraft(), [
      { type: "input", field: "to", value: "x".repeat(50) },
      { type: "input", field: "about", value: "y".repeat(500) },
    ]);
    expect(draft.inputs.to).toHaveLength(GIFT_LIMITS.name);
    expect(draft.inputs.about).toHaveLength(GIFT_LIMITS.about);
  });

  it("keeps the names on the box in step with the inputs", () => {
    const draft = reducer(editing(), { type: "input", field: "to", value: "Noorie" });
    expect(draft.gift?.to).toBe("Noorie");
    expect(draft.inputs.to).toBe("Noorie");
  });

  it("only goes to stages that have what they need", () => {
    expect(reducer(emptyDraft(), { type: "go", stage: "edit" }).stage).toBe("describe");
    expect(reducer(emptyDraft(), { type: "go", stage: "making" }).stage).toBe("describe");
    expect(reducer(editing(), { type: "go", stage: "send" }).stage).toBe("send");
  });

  it("reset starts again but remembers who it is from", () => {
    const draft = reducer(editing(), { type: "reset" });
    expect(draft).toEqual(emptyDraft("Sam"));
  });
});

describe("editing", () => {
  it("edits text within its limit, and ignores unknown fields", () => {
    let draft = reducer(editing(), { type: "edit-text", id: "letter1", field: "body", value: "z".repeat(700) });
    expect(objectOf(draft, "letter").body).toHaveLength(GIFT_LIMITS.letterBody);
    const before = draft;
    draft = reducer(draft, { type: "edit-text", id: "letter1", field: "id", value: "hacked" });
    expect(draft).toBe(before);
    draft = reducer(draft, { type: "edit-text", id: "nope", field: "body", value: "x" });
    expect(draft).toBe(before);
  });

  it("edits, adds and removes promises within the limits", () => {
    let draft = reducer(editing(), { type: "edit-promise", id: "coupons1", index: 1, value: "A short walk" });
    expect(objectOf(draft, "coupons").promises[1]).toBe("A short walk");

    draft = run(draft, [{ type: "add-promise", id: "coupons1" }, { type: "add-promise", id: "coupons1" }]);
    expect(objectOf(draft, "coupons").promises).toHaveLength(GIFT_LIMITS.promisesMax);

    draft = run(draft, [
      { type: "remove-promise", id: "coupons1", index: 0 },
      { type: "remove-promise", id: "coupons1", index: 0 },
      { type: "remove-promise", id: "coupons1", index: 0 },
    ]);
    expect(objectOf(draft, "coupons").promises).toHaveLength(GIFT_LIMITS.promisesMin);
  });

  it("takes an object out and puts it back where it was", () => {
    const removed = reducer(editing(), { type: "remove-object", id: "coupons1" });
    expect(removed.gift?.objects.map((o) => o.type)).toEqual(["letter", "musicbox"]);
    expect(removed.removed).toEqual({ object: COUPONS, index: 1 });
    const back = reducer(removed, { type: "undo-remove" });
    expect(back.gift?.objects.map((o) => o.type)).toEqual(["letter", "coupons", "musicbox"]);
    expect(back.removed).toBeNull();
  });

  it("only remembers the last thing taken out", () => {
    const draft = run(editing(), [
      { type: "remove-object", id: "letter1" },
      { type: "remove-object", id: "musicbox1" },
      { type: "undo-remove" },
    ]);
    expect(draft.gift?.objects.map((o) => o.type)).toEqual(["coupons", "musicbox"]);
  });

  it("will not put something back when the box is full", () => {
    const full = editing({
      gift: gift({ objects: [LETTER, COUPONS, MUSICBOX, ticket("t0000001"), ticket("t0000002")] }),
    });
    let draft = run(full, [{ type: "remove-object", id: "t0000001" }, { type: "add-ticket", id: "t0000003" }]);
    draft = reducer(draft, { type: "undo-remove" });
    expect(draft.gift?.objects.filter((o) => o.type === "ticket").map((o) => o.id)).toEqual(["t0000002", "t0000003"]);
    expect(draft.removed).toBeNull();
  });

  it("adds tickets up to the limit, with valid unique ids", () => {
    let draft = reducer(editing(), { type: "add-ticket", id: "BAD ID" });
    expect(canAddTicket(draft.gift)).toBe(true);
    expect(draft.gift?.objects).toHaveLength(3);
    draft = run(draft, [
      { type: "add-ticket", id: "t0000001" },
      { type: "add-ticket", id: "t0000001" },
      { type: "add-ticket", id: "t0000002" },
      { type: "add-ticket", id: "t0000003" },
    ]);
    const tickets = draft.gift?.objects.filter((o) => o.type === "ticket") ?? [];
    expect(tickets.map((t) => t.id)).toEqual(["t0000001", "t0000002"]);
    expect(tickets[0]).toEqual({ type: "ticket", id: "t0000001", title: "", detail: "", code: "", url: "", when: "" });
    expect(canAddTicket(draft.gift)).toBe(false);
  });

  it("stops adding when the box holds as many things as it can", () => {
    const six = [LETTER, COUPONS, MUSICBOX, ticket("t0000001"), ticket("t0000002")];
    expect(canAddTicket(gift({ objects: six }))).toBe(false);
  });

  it("chooses paper and ribbon from the shared sets only", () => {
    let draft = run(editing(), [
      { type: "set-paper", paper: "boughs" },
      { type: "set-ribbon", ribbon: "blush" },
    ]);
    expect(draft.gift?.wrapping).toMatchObject({ paper: "boughs", ribbon: "blush" });
    draft = reducer(draft, { type: "set-paper", paper: "plaid" as never });
    expect(draft.gift?.wrapping.paper).toBe("boughs");
  });

  it("makes new ticket ids that fit the schema", () => {
    let seed = 0;
    const id = newObjectId(() => (seed = (seed + 0.37) % 1));
    expect(id).toMatch(/^[a-z0-9]{4,12}$/);
  });
});

describe("fresh versions", () => {
  it("rewrites the letter, replacing it by id and counting once", () => {
    const fresh = { ...LETTER, body: "Noor,\n\nSomething new." };
    let draft = run(editing(), [
      { type: "start-reroll", target: "letter" },
      rerollEvent({ type: "step", step: "letter", status: "started" }),
      rerollEvent({ type: "letter-delta", text: "Noor,\n\n" }),
      rerollEvent({ type: "letter-delta", text: "Something" }),
    ]);
    expect(draft.reroll?.letter).toBe("Noor,\n\nSomething");
    expect(draft.rerollsUsed).toBe(0);

    draft = run(draft, [
      rerollEvent({ type: "object", object: fresh }),
      rerollEvent({ type: "done", gift: gift({ objects: [fresh, COUPONS, MUSICBOX] }), source: "model" }),
    ]);
    expect(objectOf(draft, "letter").body).toBe("Noor,\n\nSomething new.");
    expect(draft.reroll).toBeNull();
    expect(draft.rerollsUsed).toBe(1);
    expect(rerollsLeft(draft)).toBe(GIFT_LIMITS.rerolls - 1);
  });

  it("keeps the giver's other edits when the server's finished box differs", () => {
    const edited = reducer(editing(), { type: "edit-text", id: "musicbox1", field: "title", value: "Our song" });
    const freshCoupons = { ...COUPONS, promises: ["Tea", "Cake"] };
    const draft = run(edited, [
      { type: "start-reroll", target: "coupons" },
      rerollEvent({ type: "done", gift: gift({ objects: [LETTER, freshCoupons, MUSICBOX] }), source: "model" }),
    ]);
    expect(objectOf(draft, "coupons").promises).toEqual(["Tea", "Cake"]);
    expect(objectOf(draft, "musicbox").title).toBe("Our song");
    expect(draft.rerollsUsed).toBe(1);
  });

  it("a new tune changes only the tune, and new wrapping only paper and ribbon", () => {
    const tuneDraft = run(editing(), [
      { type: "set-paper", paper: "dots" },
      { type: "start-reroll", target: "tune" },
      rerollEvent({ type: "wrapping", wrapping: { paper: "confetti", ribbon: "navy", melody: "wistful", tune: TUNE } }),
    ]);
    expect(tuneDraft.gift?.wrapping).toEqual({ paper: "dots", ribbon: "cranberry", melody: "wistful", tune: TUNE });

    const wrapDraft = run(editing({ gift: gift({ wrapping: { ...WRAPPING, tune: TUNE } }) }), [
      { type: "start-reroll", target: "wrapping" },
      rerollEvent({ type: "wrapping", wrapping: { paper: "confetti", ribbon: "navy", melody: "bouncy", tune: null } }),
    ]);
    expect(wrapDraft.gift?.wrapping).toEqual({ paper: "confetti", ribbon: "navy", melody: "lullaby", tune: TUNE });
  });

  it("holds edits to the part being rewritten", () => {
    const draft = run(editing(), [
      { type: "start-reroll", target: "letter" },
      { type: "edit-text", id: "letter1", field: "body", value: "Mine" },
      { type: "remove-object", id: "letter1" },
    ]);
    expect(objectOf(draft, "letter").body).toBe(LETTER.body);
    const wrapping = run(editing(), [{ type: "start-reroll", target: "wrapping" }, { type: "set-paper", paper: "boughs" }]);
    expect(wrapping.gift?.wrapping.paper).toBe("stars");
  });

  it("allows one at a time, and no more than the allowance", () => {
    let draft = reducer(editing(), { type: "start-reroll", target: "letter" });
    expect(canReroll(draft, "tune")).toBe(false);
    expect(reducer(draft, { type: "start-reroll", target: "tune" }).reroll?.target).toBe("letter");
    draft = reducer(draft, { type: "stop-reroll" });
    expect(draft.reroll).toBeNull();

    const spent = editing({ rerollsUsed: GIFT_LIMITS.rerolls });
    expect(rerollsLeft(spent)).toBe(0);
    expect(reducer(spent, { type: "start-reroll", target: "letter" }).reroll).toBeNull();
  });

  it("cannot rewrite a part that was taken out", () => {
    const draft = reducer(editing(), { type: "remove-object", id: "coupons1" });
    expect(canReroll(draft, "coupons")).toBe(false);
    expect(canReroll(draft, "tune")).toBe(true);
  });

  it("does not count a failed attempt", () => {
    const draft = run(editing(), [
      { type: "start-reroll", target: "coupons" },
      rerollEvent({ type: "error", code: "unavailable", message: "" }),
    ]);
    expect(draft.reroll?.status).toBe("error");
    expect(draft.rerollsUsed).toBe(0);
    expect(reducer(draft, { type: "dismiss-reroll" }).reroll).toBeNull();
  });

  it("ignores events when nothing is being rewritten", () => {
    const before = editing();
    expect(reducer(before, rerollEvent({ type: "object", object: { ...LETTER, body: "x" } }))).toBe(before);
  });
});

describe("settleAfterLoad", () => {
  it("marks a stream that was cut by a reload as dropped", () => {
    const draft = settleAfterLoad(run(emptyDraft(), [{ type: "start-making" }]));
    expect(draft.stage).toBe("making");
    expect(draft.build?.status).toBe("error");
    expect(draft.build?.error?.code).toBe("dropped");
  });

  it("drops a running re-roll and falls back when a stage has nothing to show", () => {
    const rerolling = reducer(editing(), { type: "start-reroll", target: "tune" });
    expect(settleAfterLoad(rerolling).reroll).toBeNull();
    expect(settleAfterLoad({ ...emptyDraft(), stage: "send" }).stage).toBe("describe");
    expect(settleAfterLoad({ ...emptyDraft(), stage: "making" }).stage).toBe("describe");
  });
});
