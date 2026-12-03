import { describe, expect, it } from "vitest";
import type { Gift, LoadGiftResponse, TicketObject } from "../../shared/gift.ts";
import { answerMatches, hashAnswer, missingAnswers, normaliseAnswer, sealGift } from "../../netlify/server/gifts/secrets.ts";
import { setup } from "./helpers.ts";

const MINUTE = 60_000;

const SCRATCH: TicketObject = {
  type: "ticket",
  id: "tick0001",
  title: "Spa day",
  detail: "For two",
  code: "SPA-1234",
  url: "https://example.com/redeem",
  when: "Any Sunday",
  lock: { kind: "scratch" },
};
const QUESTION: TicketObject = {
  type: "ticket",
  id: "tick0002",
  title: "Concert",
  detail: "",
  code: "TIX-9",
  url: "",
  when: "",
  lock: { kind: "question", question: "Where did we first meet?" },
};

function giftWith(...tickets: TicketObject[]): Gift {
  return {
    v: 1,
    to: "Ammi",
    from: "Sam",
    wrapping: { paper: "dots", ribbon: "navy", melody: "lullaby", tune: null },
    objects: [{ type: "letter", id: "lett0001", body: "Dear Ammi, this one has something inside.", signoff: "" }, ...tickets],
  };
}

async function saved(body: unknown, options: Parameters<typeof setup>[0] = {}) {
  const s = setup(options);
  const res = await s.post("/", body);
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as { id: string };
  return { ...s, id };
}

describe("answers", () => {
  it("normalises case, spacing and punctuation", () => {
    expect(normaliseAnswer("  The   Pier, Brighton! ")).toBe("the pier brighton");
    expect(normaliseAnswer("Mrs. O'Brien")).toBe("mrs obrien");
    expect(normaliseAnswer("ＣＡＦÉ")).toBe("café");
    expect(normaliseAnswer("?!...")).toBe("");
  });

  it("stores only a salted SHA-256 and matches loosely", () => {
    const stored = hashAnswer("The Pier");
    expect(stored.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(stored.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored).toLowerCase()).not.toContain("pier");
    expect(hashAnswer("The Pier").hash).not.toBe(stored.hash);
    expect(answerMatches("the pier.", stored)).toBe(true);
    expect(answerMatches("pier", stored)).toBe(false);
    expect(hashAnswer("x", "salt").hash).toBe(hashAnswer("X!", "salt").hash);
  });

  it("finds question tickets without a usable answer", () => {
    const gift = giftWith(SCRATCH, QUESTION);
    expect(missingAnswers(gift, {})).toEqual(["tick0002"]);
    expect(missingAnswers(gift, { tick0002: " ?! " })).toEqual(["tick0002"]);
    expect(missingAnswers(gift, { tick0002: "the pier" })).toEqual([]);
  });
});

describe("sealGift", () => {
  it("moves codes and links into the secret part, saying which exist", () => {
    const { gift, secret } = sealGift(giftWith(SCRATCH, QUESTION), { tick0002: "The pier", lett0001: "ignored" });
    expect(gift.objects[1]).toEqual({ ...SCRATCH, code: "", url: "", sealed: { code: true, url: true } });
    expect(gift.objects[2]).toEqual({ ...QUESTION, code: "", url: "", sealed: { code: true, url: false } });
    expect(secret.tickets.tick0001).toEqual({ code: "SPA-1234", url: "https://example.com/redeem" });
    expect(secret.tickets.tick0002).toMatchObject({ code: "TIX-9", url: "" });
    expect(answerMatches("the pier", secret.tickets.tick0002!.answer!)).toBe(true);
    expect(Object.keys(secret.tickets)).toEqual(["tick0001", "tick0002"]);
  });

  it("treats a ticket without a lock, from an older client, as scratch-locked", () => {
    const { lock: _lock, ...old } = SCRATCH;
    const { gift, secret } = sealGift(giftWith(old as TicketObject));
    expect(gift.objects[1]).toMatchObject({ lock: { kind: "scratch" }, code: "", sealed: { code: true, url: true } });
    expect(secret.tickets.tick0001?.code).toBe("SPA-1234");
  });

  it("changes nothing when sealing twice", () => {
    const once = sealGift(giftWith(SCRATCH, QUESTION), { tick0002: "pier" });
    const twice = sealGift(once.gift, {}, once.secret);
    expect(twice).toEqual(once);
  });
});

describe("saving tickets", () => {
  it("never stores or returns codes, links or answers in the clear", async () => {
    const { app, id, stored } = await saved({ gift: giftWith(SCRATCH, QUESTION), answers: { tick0002: "The Pier" } });
    const record = JSON.stringify(stored(id));
    expect(record).not.toMatch(/pier/i);
    const body = (await (await app.request(`/${id}`)).json()) as LoadGiftResponse;
    const text = JSON.stringify(body);
    expect(text).not.toContain("SPA-1234");
    expect(text).not.toContain("example.com");
    expect(text).not.toContain("TIX-9");
    expect(body.gift.objects[2]).toMatchObject({ lock: QUESTION.lock, sealed: { code: true, url: false } });
  });

  it("requires an answer for a question lock", async () => {
    const { post } = setup();
    const res = await post("/", { gift: giftWith(QUESTION), answers: { tick0001: "wrong ticket" } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_request", issues: [{ path: "answers.tick0002", code: "missing_answer" }] });
  });

  it("accepts an old client's ticket with the code inline and no lock", async () => {
    const { lock: _lock, ...old } = SCRATCH;
    const { post, app, id } = await saved({ gift: giftWith(old as TicketObject) });
    void post;
    const unlocked = await app.request(`/${id}/unlock`, { method: "POST", body: JSON.stringify({ objectId: "tick0001" }) });
    expect(await unlocked.json()).toEqual({ code: "SPA-1234", url: "https://example.com/redeem" });
  });
});

describe("POST /:id/unlock", () => {
  const unlock = (s: { post: ReturnType<typeof setup>["post"]; id: string }, body: unknown, ip?: string) =>
    s.post(`/${s.id}/unlock`, body, { ip });

  it("hands over a scratch ticket and records it once", async () => {
    const s = await saved({ gift: giftWith(SCRATCH) });
    for (let i = 0; i < 2; i++) {
      const res = await unlock(s, { objectId: "tick0001" });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ code: "SPA-1234", url: "https://example.com/redeem" });
    }
    const body = (await (await s.app.request(`/${s.id}`)).json()) as LoadGiftResponse;
    expect(body.state?.unlocked).toEqual(["tick0001"]);
    expect(s.roomEvents).toEqual([{ roomId: s.id, event: { k: "unlock", objectId: "tick0001" } }]);
  });

  it("hands over a question ticket only for the right answer, however it is typed", async () => {
    const s = await saved({ gift: giftWith(QUESTION), answers: { tick0002: "The Pier" } });
    const wrong = await unlock(s, { objectId: "tick0002", answer: "the beach" });
    expect(wrong.status).toBe(403);
    expect(await wrong.json()).toEqual({ error: "wrong_answer", triesLeft: 4 });
    expect(s.roomEvents).toEqual([]);

    const right = await unlock(s, { objectId: "tick0002", answer: "  the PIER! " });
    expect(right.status).toBe(200);
    expect(await right.json()).toEqual({ code: "TIX-9", url: "" });
    // Again, from another device: still needs the answer, and gives the same thing.
    expect((await unlock(s, { objectId: "tick0002" }, "198.51.100.8")).status).toBe(400);
    expect(await (await unlock(s, { objectId: "tick0002", answer: "the pier" })).json()).toEqual({ code: "TIX-9", url: "" });
    expect(s.roomEvents).toHaveLength(1);
  });

  it("allows 5 wrong answers per 10 minutes per visitor", async () => {
    const s = await saved({ gift: giftWith(QUESTION), answers: { tick0002: "pier" } });
    const left: number[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await unlock(s, { objectId: "tick0002", answer: `guess ${i}` });
      expect(res.status).toBe(403);
      left.push(((await res.json()) as { triesLeft: number }).triesLeft);
    }
    expect(left).toEqual([4, 3, 2, 1, 0]);
    // Even the right answer waits now.
    const blocked = await unlock(s, { objectId: "tick0002", answer: "pier" });
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "too_many_tries" });
    expect(blocked.headers.get("retry-after")).toBe("600");
    // Someone else on another network still has their own tries.
    expect((await unlock(s, { objectId: "tick0002", answer: "pier" }, "198.51.100.8")).status).toBe(200);
    s.clock.advance(10 * MINUTE);
    expect((await unlock(s, { objectId: "tick0002", answer: "pier" })).status).toBe(200);
  });

  it("allows 40 wrong answers per gift per day from anyone", async () => {
    const s = await saved({ gift: giftWith(QUESTION), answers: { tick0002: "pier" } });
    for (let i = 0; i < 40; i++) {
      const res = await unlock(s, { objectId: "tick0002", answer: "nope" }, `198.51.100.${i % 8}`);
      if (i % 5 === 4) s.clock.advance(10 * MINUTE);
      expect(res.status).toBe(403);
    }
    const res = await unlock(s, { objectId: "tick0002", answer: "pier" }, "203.0.113.200");
    expect(res.status).toBe(429);
    s.clock.advance(24 * 60 * MINUTE);
    expect((await unlock(s, { objectId: "tick0002", answer: "pier" }, "203.0.113.200")).status).toBe(200);
  });

  it("does not count tries on scratch tickets", async () => {
    const s = await saved({ gift: giftWith(SCRATCH) });
    for (let i = 0; i < 10; i++) expect((await unlock(s, { objectId: "tick0001" })).status).toBe(200);
  });

  it("is 404 for unknown gifts and objects, and 400 for a bad body", async () => {
    const s = await saved({ gift: giftWith(SCRATCH) });
    expect(await (await unlock(s, { objectId: "nope" })).json()).toEqual({ error: "not_found" });
    expect((await unlock(s, { objectId: "lett0001" })).status).toBe(404);
    expect((await s.post("/abcdefghjk/unlock", { objectId: "tick0001" })).status).toBe(404);
    expect((await unlock(s, { answer: "x" })).status).toBe(400);
    expect((await unlock(s, "{")).status).toBe(400);
  });
});
