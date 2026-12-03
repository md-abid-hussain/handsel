import { describe, expect, it } from "vitest";
import { Gift, type GenerateEvent, type GiftObject, type RerollTarget } from "../../shared/gift.ts";
import { rerollProblem } from "../../netlify/server/gifts/job.ts";
import { doneGift, FakeModel, GOOD_LETTER_BODY, letterText, readSse, REQUEST, setup, shape } from "./helpers.ts";

const PHOTOS: GiftObject = {
  type: "photos",
  id: "pho1",
  title: "Us",
  photos: [{ key: "a".repeat(24), caption: "The pier" }],
};
const VOICE: GiftObject = { type: "voice", id: "voi1", title: "Hello", key: "b".repeat(24), seconds: 12 };
const TICKET: GiftObject = {
  type: "ticket",
  id: "tic1",
  title: "Concert",
  detail: "",
  code: "",
  url: "",
  when: "Friday",
  lock: { kind: "question", question: "Where did we meet?" },
  sealed: { code: true, url: false },
};
const OLD_MUSIC_BOX: GiftObject = { type: "musicbox", id: "mus1", title: "Old tune" };

const BASE: Gift = {
  v: 1,
  to: "Ammi",
  from: "Sam",
  wrapping: { paper: "dots", ribbon: "cream", melody: "lullaby", tune: null, backdrop: "oak" },
  objects: [
    { type: "letter", id: "let1", body: "Dear Ammi, an older letter that the giver wants to change.", signoff: "Sam" },
    { type: "coupons", id: "cou1", title: "Old promises", promises: ["A walk", "A talk"] },
    PHOTOS,
    VOICE,
    TICKET,
    OLD_MUSIC_BOX,
  ],
  openAt: "2026-12-25T08:00:00Z",
};

function reroll(target: RerollTarget, gift: Gift = BASE) {
  return { gift, about: REQUEST.about, target };
}

function find<T extends GiftObject["type"]>(gift: Gift, type: T) {
  return gift.objects.find((o): o is Extract<GiftObject, { type: T }> => o.type === type);
}

/** Everything except the given types is passed through exactly. */
function untouched(gift: Gift, except: GiftObject["type"][]) {
  expect(gift.objects.filter((o) => !except.includes(o.type))).toEqual(BASE.objects.filter((o) => !except.includes(o.type)));
  expect(gift.openAt).toBe(BASE.openAt);
}

describe("POST /reroll", () => {
  it("rewrites the letter, keeping its id, and passes photos, voice, tickets and an old music box through", async () => {
    const { post, fake } = setup();
    const { events } = await readSse(await post("/reroll", reroll("letter")));
    expect(shape(events)).toEqual(["letter:started", "object:letter", "letter:done", "done"]);
    // A fresh server has no brief kept for this gift, so it reads the description first.
    expect(fake!.calls.map((c) => c.step)).toEqual(["brief", "letter"]);
    // The earlier letter is shown to the model so it writes a different one.
    expect(fake!.callsFor("letter")[0]!.params.messages[0]!.content).toContain("<earlier>");
    const { gift, source } = doneGift(events);
    expect(source).toBe("model");
    expect(Gift.safeParse(gift).success).toBe(true);
    expect(find(gift, "letter")).toEqual({ type: "letter", id: "let1", body: GOOD_LETTER_BODY, signoff: "With love, Sam" });
    expect(letterText(events)).toBe(GOOD_LETTER_BODY);
    expect(gift.objects.map((o) => o.id)).toEqual(["let1", "cou1", "pho1", "voi1", "tic1", "mus1"]);
    untouched(gift, ["letter"]);
    expect(gift.wrapping).toEqual(BASE.wrapping);
  });

  it("rewrites the coupons in place", async () => {
    const { post } = setup();
    const { events } = await readSse(await post("/reroll", reroll("coupons")));
    const { gift } = doneGift(events);
    expect(find(gift, "coupons")).toMatchObject({ id: "cou1", title: "Rose garden promises" });
    untouched(gift, ["coupons"]);
  });

  it("composes a new tune into the wrapping and adds no music box", async () => {
    const { post } = setup();
    const { events } = await readSse(await post("/reroll", reroll("tune")));
    expect(shape(events)).toEqual(["tune:started", "wrapping", "tune:done", "done"]);
    const { gift } = doneGift(events);
    expect(gift.wrapping.tune).not.toBeNull();
    expect(gift.wrapping).toMatchObject({ paper: "dots", ribbon: "cream", melody: "lullaby", backdrop: "oak" });
    untouched(gift, []);
  });

  it("does not add a music box to a gift without one", async () => {
    const gift = { ...BASE, objects: BASE.objects.filter((o) => o.type !== "musicbox") };
    const { post } = setup();
    const { gift: done } = doneGift((await readSse(await post("/reroll", reroll("tune", gift)))).events);
    expect(done.objects.some((o) => o.type === "musicbox")).toBe(false);
  });

  it("picks new wrapping and keeps the tune and the backdrop", async () => {
    const tune = { scale: "major" as const, root: 60, bpm: 90, notes: Array.from({ length: 12 }, (): [number, 1] => [0, 1]) };
    const gift = { ...BASE, wrapping: { ...BASE.wrapping, tune } };
    const { post, fake } = setup();
    const { events } = await readSse(await post("/reroll", reroll("wrapping", gift)));
    expect(shape(events)).toEqual(["wrapping:started", "wrapping", "wrapping:done", "done"]);
    expect(fake!.calls[0]!.params.messages[0]!.content).toContain("different look from the current one (paper dots");
    const done = doneGift(events).gift;
    expect(done.wrapping).toEqual({ paper: "stars", ribbon: "navy", melody: "wistful", tune, backdrop: "oak" });
  });

  it("asks again when the model returns the same wrapping", async () => {
    const same = { kind: "json", value: { suitable: true, paper: "dots", ribbon: "cream", melody: "lullaby" } } as const;
    const fake = new FakeModel().on("wrapping", same, same);
    const { post } = setup({ fake });
    const { events } = await readSse(await post("/reroll", reroll("wrapping")));
    expect(fake.calls).toHaveLength(2);
    const { gift, source } = doneGift(events);
    expect(source).toBe("template");
    expect(gift.wrapping.paper).not.toBe("dots");
  });

  it("adds a part that the gift does not have yet, with a new id", async () => {
    const gift = { ...BASE, objects: BASE.objects.filter((o) => o.type !== "letter") };
    const { post } = setup();
    const { events } = await readSse(await post("/reroll", reroll("letter", gift)));
    const done = doneGift(events).gift;
    expect(find(done, "letter")?.id).toBe("obj01");
    expect(done.objects).toHaveLength(6);
  });

  it("refuses with 400 to add a part to a full box", async () => {
    const second: GiftObject = { ...TICKET, id: "tic2" };
    const full: Gift = { ...BASE, objects: [...BASE.objects.filter((o) => o.type !== "letter"), second] };
    expect(Gift.safeParse(full).success).toBe(true);
    const { post, fake } = setup();
    const res = await post("/reroll", reroll("letter", full));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_request", issues: [{ path: "target", code: "no room for a letter" }] });
    expect(rerollProblem(reroll("coupons", full))).toBeNull();
    expect(fake!.calls).toHaveLength(0);
  });

  it("uses templates without a key, and still changes the part", async () => {
    const { post } = setup({ fake: null });
    for (const target of ["letter", "coupons", "wrapping"] as const) {
      const { events } = await readSse(await post("/reroll", reroll(target)));
      const { gift, source } = doneGift(events);
      expect(source).toBe("template");
      expect(Gift.safeParse(gift).success).toBe(true);
      expect(gift).not.toEqual(BASE);
    }
    const { gift } = doneGift((await readSse(await post("/reroll", reroll("tune")))).events);
    expect(gift.wrapping.tune).toBeNull();
  });

  it("declines like generate does", async () => {
    const fake = new FakeModel().on("letter", { kind: "refusal" });
    const { post } = setup({ fake });
    const { events } = await readSse(await post("/reroll", reroll("letter")));
    expect(events.at(-1)).toMatchObject({ type: "error", code: "declined" });
  });

  it("rejects an invalid gift or an unknown target with 400", async () => {
    const { post, fake } = setup();
    const badGift = { ...BASE, objects: [...BASE.objects.slice(0, 5), BASE.objects[0]!] };
    expect((await post("/reroll", reroll("letter", badGift))).status).toBe(400);
    expect((await post("/reroll", { ...reroll("letter"), target: "photos" })).status).toBe(400);
    expect((await post("/reroll", { gift: BASE, target: "letter" })).status).toBe(400);
    expect(fake!.calls).toHaveLength(0);
  });

  it("streams events the client can apply in place", async () => {
    const { post } = setup();
    const { events } = await readSse(await post("/reroll", reroll("coupons")));
    const object = events.find((e): e is Extract<GenerateEvent, { type: "object" }> => e.type === "object");
    expect(object?.object.id).toBe("cou1");
  });
});
