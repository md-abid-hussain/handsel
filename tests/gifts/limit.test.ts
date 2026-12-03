import { describe, expect, it } from "vitest";
import {
  GIFT_HEADERS,
  type Gift,
  type LimitReachedGiftResponse,
  type LoadGiftResponse,
  type LockedGiftResponse,
  type SaveGiftResponse,
} from "../../shared/gift.ts";
import { setup } from "./helpers.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);

/** Client ids as the browser library makes them: 32 hex characters. */
const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);

const GIFT: Gift = {
  v: 1,
  to: "Ammi",
  from: "Sam",
  wrapping: { paper: "stars", ribbon: "blush", melody: "wistful", tune: null },
  objects: [
    { type: "letter", id: "lett0001", body: "Dear Ammi, only for you three.", signoff: "" },
    { type: "coupons", id: "coup0001", title: "Promises", promises: ["A walk", "A talk"] },
    { type: "ticket", id: "tick0001", title: "Spa", detail: "", code: "SPA-1", url: "", when: "" },
  ],
};

async function saved(gift: Gift) {
  const s = setup();
  const res = await s.post("/", { gift });
  expect(res.status).toBe(201);
  const { id, ownerKey } = (await res.json()) as SaveGiftResponse;
  const load = async (client: string | null, extra: Record<string, string> = {}) => {
    const res = await s.app.request(`/${id}`, { headers: { ...(client ? { [GIFT_HEADERS.clientId]: client } : {}), ...extra } });
    expect(res.status).toBe(200);
    return (await res.json()) as LoadGiftResponse | LimitReachedGiftResponse | LockedGiftResponse;
  };
  const owner = { authorization: `Bearer ${ownerKey}` };
  return { ...s, id, ownerKey: ownerKey!, load, owner };
}

const isFull = (body: unknown): body is LoadGiftResponse => typeof body === "object" && body !== null && "gift" in body;

describe("Gift.openLimit", () => {
  it("accepts 1 to 20, and nothing else", async () => {
    const { post } = setup();
    for (const openLimit of [0, 21, 1.5, -1, "3"]) {
      expect((await post("/", { gift: { ...GIFT, openLimit } })).status).toBe(400);
    }
    for (const openLimit of [1, 20]) expect((await post("/", { gift: { ...GIFT, openLimit } })).status).toBe(201);
  });
});

describe("GET /:id with an openLimit", () => {
  it("gives places to the first browsers, in order, and lets them come back", async () => {
    const s = await saved({ ...GIFT, openLimit: 2 });
    expect(isFull(await s.load(A))).toBe(true);
    expect(isFull(await s.load(B))).toBe(true);
    const third = await s.load(C);
    expect(third).toEqual({
      id: s.id,
      limitReached: true,
      openLimit: 2,
      to: "Ammi",
      from: "Sam",
      wrapping: GIFT.wrapping,
    } satisfies LimitReachedGiftResponse);
    // Nothing from inside, not even object ids.
    expect(JSON.stringify(third)).not.toMatch(/lett0001|coup0001|tick0001|only for you/);
    expect(isFull(await s.load(A))).toBe(true);
    expect(isFull(await s.load(B))).toBe(true);
    expect(isFull(await s.load(C))).toBe(false);
  });

  it("treats a missing or malformed client id as a browser beyond the limit", async () => {
    const s = await saved({ ...GIFT, openLimit: 3 });
    expect(await s.load(null)).toMatchObject({ limitReached: true });
    expect(await s.load("short")).toMatchObject({ limitReached: true });
    expect(await s.load("has spaces in it, sixteen+")).toMatchObject({ limitReached: true });
    expect((s.stored(s.id)?.places as { hashes: string[] }).hashes).toEqual([]);
  });

  it("always gives the sender's own browser the whole gift, without taking a place", async () => {
    const s = await saved({ ...GIFT, openLimit: 1 });
    expect(isFull(await s.load(null, s.owner))).toBe(true);
    expect(isFull(await s.load(A, s.owner))).toBe(true);
    expect(isFull(await s.load(B))).toBe(true);
    expect(isFull(await s.load(C))).toBe(false);
    // A wrong key is just a browser like any other.
    expect(await s.load(C, { authorization: `Bearer ${"q".repeat(43)}` })).toMatchObject({ limitReached: true });
  });

  it("checks the time lock first: a locked gift takes no places", async () => {
    const s = await saved({ ...GIFT, openLimit: 1, openAt: new Date(NOW + DAY).toISOString() });
    expect(await s.load(A)).toMatchObject({ locked: true });
    expect(await s.load(B)).toMatchObject({ locked: true });
    expect((s.stored(s.id)?.places as { hashes: string[] }).hashes).toEqual([]);
    // The sender still sees it all.
    expect(isFull(await s.load(null, s.owner))).toBe(true);
    s.clock.advance(DAY);
    expect(isFull(await s.load(B))).toBe(true);
    expect(isFull(await s.load(A))).toBe(false);
  });

  it("gives the last place to exactly one of two browsers racing for it", async () => {
    const s = await saved({ ...GIFT, openLimit: 1 });
    const [first, second] = await Promise.all([s.load(A), s.load(B)]);
    expect([isFull(first), isFull(second)].filter(Boolean)).toHaveLength(1);
  });

  it("keeps only salted hashes of client ids", async () => {
    const s = await saved({ ...GIFT, openLimit: 2 });
    await s.load(A);
    await s.load(B);
    const record = JSON.stringify(s.stored(s.id));
    expect(record).not.toContain(A);
    expect(record).not.toContain(B);
    expect((s.stored(s.id)?.places as { hashes: string[] }).hashes).toHaveLength(2);
  });

  it("behaves as before when no limit is set", async () => {
    const s = await saved(GIFT);
    for (const client of [null, A, B, C, null]) expect(isFull(await s.load(client))).toBe(true);
    expect((s.stored(s.id)?.places as { hashes: string[] }).hashes).toEqual([]);
  });
});

describe("unlock and redeem in a limited gift", () => {
  it("are for browsers holding a place, and the sender", async () => {
    const s = await saved({ ...GIFT, openLimit: 1 });
    await s.load(A);
    const act = (path: string, body: unknown, headers: Record<string, string>) =>
      s.app.request(`/${s.id}/${path}`, { method: "POST", body: JSON.stringify(body), headers });

    const outsiders: Array<Record<string, string>> = [{ [GIFT_HEADERS.clientId]: B }, {}];
    for (const headers of outsiders) {
      const unlock = await act("unlock", { objectId: "tick0001" }, headers);
      expect(unlock.status).toBe(403);
      expect(await unlock.json()).toEqual({ error: "limit_reached" });
      expect((await act("redeem", { objectId: "coup0001", index: 0 }, headers)).status).toBe(403);
    }
    expect(s.roomEvents).toEqual([]);

    expect(await (await act("unlock", { objectId: "tick0001" }, { [GIFT_HEADERS.clientId]: A })).json()).toEqual({
      code: "SPA-1",
      url: "",
    });
    expect((await act("redeem", { objectId: "coup0001", index: 1 }, { [GIFT_HEADERS.clientId]: A })).status).toBe(200);
    expect((await act("redeem", { objectId: "coup0001", index: 0 }, s.owner)).status).toBe(200);
  });

  it("need no client id when the gift has no limit", async () => {
    const s = await saved(GIFT);
    expect((await s.post(`/${s.id}/redeem`, { objectId: "coup0001", index: 0 })).status).toBe(200);
  });
});
