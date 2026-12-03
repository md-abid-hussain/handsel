import { describe, expect, it, vi } from "vitest";
import { ROOM_ID_PATTERN } from "../../shared/protocol.ts";
import type { Gift, LoadGiftResponse } from "../../shared/gift.ts";
import { MemoryBlobs, ResilientBlobs } from "../../netlify/server/gifts/blobs.ts";
import { GiftConflictError, GiftStore, GIFT_TTL_MS } from "../../netlify/server/gifts/store.ts";
import { setup } from "./helpers.ts";

const GIFT: Gift = {
  v: 1,
  to: "Ammi",
  from: "Sam",
  wrapping: { paper: "boughs", ribbon: "marigold", melody: "wistful", tune: null },
  objects: [
    { type: "letter", id: "abcd1234", body: "Dear Ammi, happy birthday.", signoff: "Sam" },
    { type: "coupons", id: "efgh5678", title: "Promises", promises: ["A walk", "A talk", "A song"] },
  ],
};

const DAY = 86_400_000;

async function save(post: ReturnType<typeof setup>["post"], body: unknown): Promise<string> {
  const res = await post("/", body);
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe("POST / and GET /:id", () => {
  it("saves a gift under a room-style id and loads it back with its state", async () => {
    const { app, post, clock, stored } = setup();
    const id = await save(post, { gift: GIFT });
    expect(id).toMatch(ROOM_ID_PATTERN);

    expect(stored(id)).toEqual({
      v: 1,
      id,
      gift: GIFT,
      createdAt: clock.now(),
      expiresAt: clock.now() + GIFT_TTL_MS,
      secret: { tickets: {} },
      state: { redeemed: {}, unlocked: [] },
      // The sender's key only as a salted hash; places start empty.
      owner: { salt: expect.stringMatching(/^[0-9a-f]{32}$/), hash: expect.stringMatching(/^[0-9a-f]{64}$/) },
      places: { salt: expect.stringMatching(/^[0-9a-f]{32}$/), hashes: [] },
    });

    const loaded = await app.request(`/${id}`);
    expect(loaded.status).toBe(200);
    expect(loaded.headers.get("cache-control")).toBe("no-store");
    const body: LoadGiftResponse = await loaded.json();
    expect(body).toEqual({ id, gift: GIFT, createdAt: clock.now(), state: { redeemed: {}, unlocked: [] } });
  });

  it("gives every saved gift a new id, and never overwrites one", async () => {
    const ids = ["abcdefghjk", "abcdefghjk", "bcdefghjkm"];
    const { post, stored } = setup({ newGiftId: () => ids.shift() ?? "cdefghjkmn" });
    const first = await save(post, { gift: GIFT });
    const second = await save(post, { gift: { ...GIFT, to: "Nana" } });
    expect([first, second]).toEqual(["abcdefghjk", "bcdefghjkm"]);
    expect((stored(first)?.gift as Gift).to).toBe("Ammi");
  });

  it("rejects gifts that fail the schema with 400", async () => {
    const { post, blobs } = setup();
    const duplicateIds = { ...GIFT, objects: [GIFT.objects[0], { ...GIFT.objects[1], id: "abcd1234" }] };
    const cases = [
      { gift: duplicateIds },
      { gift: { ...GIFT, to: "" } },
      { gift: { ...GIFT, objects: [] } },
      { gift: { ...GIFT, wrapping: { ...GIFT.wrapping, paper: "plaid" } } },
      { gift: { ...GIFT, openAt: "next tuesday" } },
      { gift: GIFT, answers: { abcd1234: "x".repeat(41) } },
      { nope: true },
    ];
    for (const body of cases) expect((await post("/", body)).status).toBe(400);
    expect((await post("/", "not json")).status).toBe(400);
    expect(blobs.entries.size).toBe(0);
  });

  it("rejects bodies over 64 KB with 413", async () => {
    const { post } = setup();
    const res = await post("/", { gift: GIFT, padding: "x".repeat(70_000) });
    expect(res.status).toBe(413);
  });

  it("returns 404 JSON for bad, unknown, malformed or expired ids", async () => {
    const { app, post, blobs, clock } = setup();
    for (const path of ["/nope", "/ABCDEFGHJK", "/abcdefghjk", "/generate", "/abcdefghjk/extra"]) {
      const res = await app.request(path);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }

    await blobs.setJSON("bcdefghjkm", { v: 1, id: "bcdefghjkm", gift: { nope: 1 }, createdAt: 1, expiresAt: 9e15 });
    expect((await app.request("/bcdefghjkm")).status).toBe(404);
    await blobs.setJSON("cdefghjkmn", { v: 1, id: "someoneelse", gift: GIFT, createdAt: 1, expiresAt: clock.now() + DAY });
    expect((await app.request("/cdefghjkmn")).status).toBe(404);

    const id = await save(post, { gift: GIFT });
    clock.advance(GIFT_TTL_MS - 1);
    expect((await app.request(`/${id}`)).status).toBe(200);
    clock.advance(1);
    expect((await app.request(`/${id}`)).status).toBe(404);
    await vi.waitFor(() => expect(blobs.has(id)).toBe(false));
  });

  it("keeps gifts 30 days, and lets a gift stored under the old 60 days go 30 days after it was made", async () => {
    expect(GIFT_TTL_MS).toBe(30 * DAY);
    const { app, blobs, clock } = setup();
    const made = clock.now();
    const old = { v: 1, gift: GIFT, createdAt: made, expiresAt: made + 60 * DAY };
    await blobs.setJSON("efghjkmnpq", { ...old, id: "efghjkmnpq" });
    // A time-locked one counts from its opening time.
    const opens = made + 10 * DAY;
    await blobs.setJSON("fghjkmnpqr", { ...old, id: "fghjkmnpqr", gift: { ...GIFT, openAt: new Date(opens).toISOString() }, expiresAt: opens + 60 * DAY });

    clock.advance(30 * DAY - 1);
    expect((await app.request("/efghjkmnpq")).status).toBe(200);
    clock.advance(1);
    expect((await app.request("/efghjkmnpq")).status).toBe(404);
    await vi.waitFor(() => expect(blobs.has("efghjkmnpq")).toBe(false));
    clock.advance(10 * DAY - 1);
    expect((await app.request("/fghjkmnpqr")).status).toBe(200);
    clock.advance(1);
    expect((await app.request("/fghjkmnpqr")).status).toBe(404);
  });

  it("still loads a record saved before state and sealing existed", async () => {
    const { app, blobs, clock } = setup();
    const ticket = { type: "ticket", id: "tick0001", title: "Spa day", detail: "", code: "SPA-123", url: "", when: "" } as const;
    await blobs.setJSON("dfghjkmnpq", {
      v: 1,
      id: "dfghjkmnpq",
      gift: { ...GIFT, objects: [...GIFT.objects, ticket] },
      createdAt: clock.now(),
      expiresAt: clock.now() + DAY,
    });
    const body: LoadGiftResponse = await (await app.request("/dfghjkmnpq")).json();
    expect(body.state).toEqual({ redeemed: {}, unlocked: [] });
    expect(body.gift.objects[2]).toEqual({ ...ticket, code: "", lock: { kind: "scratch" }, sealed: { code: true, url: false } });
  });
});

describe("storage when Blobs misbehaves", () => {
  it("keeps gifts in memory when Blobs cannot be created", async () => {
    const warnings: string[] = [];
    const giftBlobs = new ResilientBlobs({
      primary: () => {
        throw new Error("MissingBlobsEnvironmentError");
      },
      label: "gifts",
      warn: (message) => warnings.push(message),
    });
    const { app, post } = setup({ giftBlobs });
    const id = await save(post, { gift: GIFT });
    expect((await app.request(`/${id}`)).status).toBe(200);
    expect(giftBlobs.isDurable()).toBe(false);
    await save(post, { gift: GIFT });
    expect(warnings).toEqual(["[gifts] Netlify Blobs unavailable; keeping data in memory only"]);
  });

  it("falls back to memory for a failed write and keeps using Blobs afterwards", async () => {
    const primary = new MemoryBlobs();
    const giftBlobs = new ResilientBlobs({ primary: () => primary, label: "gifts", warn: () => {} });
    const { app, post } = setup({ giftBlobs });
    primary.failWrites = true;
    const kept = await save(post, { gift: GIFT });
    expect(primary.has(kept)).toBe(false);
    expect((await app.request(`/${kept}`)).status).toBe(200);
    primary.failWrites = false;
    const next = await save(post, { gift: GIFT });
    expect(primary.has(next)).toBe(true);
    expect(giftBlobs.isDurable()).toBe(true);
  });

  it("answers 404 rather than 500 when a Blobs read fails", async () => {
    const primary = new MemoryBlobs();
    const giftBlobs = new ResilientBlobs({ primary: () => primary, label: "gifts", warn: () => {} });
    const { app } = setup({ giftBlobs });
    primary.failReads = true;
    expect((await app.request("/abcdefghjk")).status).toBe(404);
  });
});

describe("GiftStore updates", () => {
  it("only writes over the version it read, retrying when someone else wrote first", async () => {
    const blobs = new MemoryBlobs();
    const store = new GiftStore({ backend: blobs, now: () => 1000 });
    const record = await store.create(GIFT, { tickets: {} });
    let interfered = false;
    const result = await store.update(record.id, (r) => {
      if (!interfered) {
        interfered = true;
        // Another instance redeems a coupon between our read and our write.
        void blobs.setJSON(r.id, { ...r, state: { redeemed: { efgh5678: [2] }, unlocked: [] } });
      }
      return { ...r, state: { ...r.state, unlocked: [...r.state.unlocked, "x"] } };
    });
    expect(result?.changed).toBe(true);
    expect(result?.record.state).toEqual({ redeemed: { efgh5678: [2] }, unlocked: ["x"] });
  });

  it("runs one change at a time per gift in this process", async () => {
    const store = new GiftStore({ backend: new MemoryBlobs(), now: () => 1000 });
    const record = await store.create(GIFT, { tickets: {} });
    const add = (n: number) =>
      store.update(record.id, (r) => ({ ...r, state: { ...r.state, redeemed: { c: [...(r.state.redeemed.c ?? []), n] } } }));
    await Promise.all([add(0), add(1), add(2)]);
    expect((await store.load(record.id))?.state.redeemed.c).toEqual([0, 1, 2]);
  });

  it("gives up with a conflict error when the record never settles, and recovers afterwards", async () => {
    const blobs = new MemoryBlobs();
    const store = new GiftStore({ backend: blobs, now: () => 1000 });
    const record = await store.create(GIFT, { tickets: {} });
    const always = store.update(record.id, (r) => {
      void blobs.setJSON(r.id, { ...r });
      return { ...r };
    });
    await expect(always).rejects.toBeInstanceOf(GiftConflictError);
    expect((await store.update(record.id, () => null))?.changed).toBe(false);
  });

  it("is null for a gift that does not exist", async () => {
    const store = new GiftStore({ backend: new MemoryBlobs() });
    expect(await store.update("abcdefghjk", (r) => r)).toBeNull();
  });
});
