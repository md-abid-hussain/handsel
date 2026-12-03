import { describe, expect, it } from "vitest";
import type { Gift, GiftState, LoadGiftResponse, LockedGiftResponse } from "../../shared/gift.ts";
import { setup } from "./helpers.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);

const GIFT: Gift = {
  v: 1,
  to: "Ammi",
  from: "Sam",
  wrapping: { paper: "stars", ribbon: "blush", melody: "wistful", tune: null, backdrop: "midnight" },
  objects: [
    { type: "coupons", id: "coup0001", title: "Promises", promises: ["A walk", "A talk", "A song"] },
    { type: "ticket", id: "tick0001", title: "Spa", detail: "", code: "SPA", url: "", when: "" },
  ],
};

async function saved(gift: Gift = GIFT) {
  const s = setup();
  const res = await s.post("/", { gift });
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as { id: string };
  return { ...s, id };
}

describe("POST /:id/redeem", () => {
  it("records a redeemed coupon once, returns the state, and tells the room", async () => {
    const s = await saved();
    const first = await s.post(`/${s.id}/redeem`, { objectId: "coup0001", index: 2 });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ redeemed: { coup0001: [2] }, unlocked: [] } satisfies GiftState);

    const again = await s.post(`/${s.id}/redeem`, { objectId: "coup0001", index: 2 });
    expect(await again.json()).toEqual({ redeemed: { coup0001: [2] }, unlocked: [] });
    await s.post(`/${s.id}/redeem`, { objectId: "coup0001", index: 0 });

    const loaded = (await (await s.app.request(`/${s.id}`)).json()) as LoadGiftResponse;
    expect(loaded.state).toEqual({ redeemed: { coup0001: [0, 2] }, unlocked: [] });
    expect(s.roomEvents).toEqual([
      { roomId: s.id, event: { k: "redeem", objectId: "coup0001", index: 2 } },
      { roomId: s.id, event: { k: "redeem", objectId: "coup0001", index: 0 } },
    ]);
  });

  it("keeps state from redeems and unlocks together", async () => {
    const s = await saved();
    await s.post(`/${s.id}/redeem`, { objectId: "coup0001", index: 1 });
    await s.post(`/${s.id}/unlock`, { objectId: "tick0001" });
    const loaded = (await (await s.app.request(`/${s.id}`)).json()) as LoadGiftResponse;
    expect(loaded.state).toEqual({ redeemed: { coup0001: [1] }, unlocked: ["tick0001"] });
  });

  it("accepts concurrent redeems without losing any", async () => {
    const s = await saved();
    await Promise.all([0, 1, 2].map((index) => s.post(`/${s.id}/redeem`, { objectId: "coup0001", index })));
    const loaded = (await (await s.app.request(`/${s.id}`)).json()) as LoadGiftResponse;
    expect(loaded.state?.redeemed).toEqual({ coup0001: [0, 1, 2] });
  });

  it("is 404 for a missing object, a non-coupon object or an index past the promises", async () => {
    const s = await saved();
    for (const body of [
      { objectId: "nope", index: 0 },
      { objectId: "tick0001", index: 0 },
      { objectId: "coup0001", index: 3 },
    ]) {
      const res = await s.post(`/${s.id}/redeem`, body);
      expect(res.status).toBe(404);
    }
    expect((await s.post(`/${s.id}/redeem`, { objectId: "coup0001", index: 10 })).status).toBe(400);
    expect((await s.post(`/${s.id}/redeem`, { objectId: "coup0001", index: -1 })).status).toBe(400);
    expect((await s.post("/abcdefghjk/redeem", { objectId: "coup0001", index: 0 })).status).toBe(404);
    expect(s.roomEvents).toEqual([]);
  });

  it("still answers when telling the room fails", async () => {
    const s = setup({
      onRoomEvent: () => {
        throw new Error("hub down");
      },
    });
    const { id } = (await (await s.post("/", { gift: GIFT })).json()) as { id: string };
    const res = await s.post(`/${id}/redeem`, { objectId: "coup0001", index: 0 });
    expect(res.status).toBe(200);
  });
});

describe("time lock", () => {
  const locked: Gift = { ...GIFT, openAt: new Date(NOW + 2 * DAY).toISOString() };

  it("returns only the wrapped parcel until openAt, then the whole gift", async () => {
    const s = await saved(locked);
    const early = await s.app.request(`/${s.id}`);
    expect(early.status).toBe(200);
    const parcel = (await early.json()) as LockedGiftResponse;
    expect(parcel).toEqual({ id: s.id, locked: true, openAt: locked.openAt, to: "Ammi", from: "Sam", wrapping: GIFT.wrapping });
    expect(JSON.stringify(parcel)).not.toContain("Promises");

    s.clock.advance(2 * DAY);
    const open = (await (await s.app.request(`/${s.id}`)).json()) as LoadGiftResponse;
    expect(open.gift.objects).toHaveLength(2);
    expect(open.state).toEqual({ redeemed: {}, unlocked: [] });
  });

  it("refuses unlock and redeem with 423 while locked", async () => {
    const s = await saved(locked);
    const unlock = await s.post(`/${s.id}/unlock`, { objectId: "tick0001" });
    expect(unlock.status).toBe(423);
    expect(await unlock.json()).toEqual({ error: "locked" });
    const redeem = await s.post(`/${s.id}/redeem`, { objectId: "coup0001", index: 0 });
    expect(redeem.status).toBe(423);
    expect(s.roomEvents).toEqual([]);

    s.clock.advance(2 * DAY);
    expect((await s.post(`/${s.id}/unlock`, { objectId: "tick0001" })).status).toBe(200);
    expect((await s.post(`/${s.id}/redeem`, { objectId: "coup0001", index: 0 })).status).toBe(200);
  });

  it("keeps a time-locked gift for 60 days after it opens", async () => {
    const s = await saved({ ...GIFT, openAt: new Date(NOW + 30 * DAY).toISOString() });
    expect(s.stored(s.id)?.expiresAt).toBe(NOW + 90 * DAY);
  });

  it("treats a past openAt as no lock, and refuses one more than a year ahead", async () => {
    const past = await saved({ ...GIFT, openAt: new Date(NOW - DAY).toISOString() });
    expect(((await (await past.app.request(`/${past.id}`)).json()) as LoadGiftResponse).gift).toBeDefined();
    const { post } = setup();
    const res = await post("/", { gift: { ...GIFT, openAt: new Date(NOW + 400 * DAY).toISOString() } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_request", issues: [{ path: "gift.openAt", code: "too_far" }] });
  });
});
