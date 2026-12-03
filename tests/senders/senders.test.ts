import { describe, expect, it } from "vitest";
import {
  GIFT_HEADERS,
  SENDER_LIMITS,
  type CreateSenderResponse,
  type Gift,
  type SaveGiftResponse,
  type SenderGift,
  type SenderGiftsResponse,
} from "../../shared/gift.ts";
import { MemoryBlobs } from "../../netlify/server/gifts/blobs.ts";
import { createGiftsApp } from "../../netlify/server/gifts/index.ts";
import { GiftStore } from "../../netlify/server/gifts/store.ts";
import { deriveCodeKeys, newSenderCode, normaliseSenderCode } from "../../netlify/server/senders/code.ts";
import { createSendersApp } from "../../netlify/server/senders/index.ts";
import { decryptList, encryptList, SENDER_TTL_MS, SenderStore } from "../../netlify/server/senders/store.ts";
import { SENDER_WORDS } from "../../netlify/server/senders/words.ts";

const DAY = 86_400_000;
const MINUTE = 60_000;
/** Cheap scrypt for tests; the default is checked on its own below. */
const COST = { N: 2 ** 10, r: 8, p: 1 };

const GIFT = (to: string): Gift => ({
  v: 1,
  to,
  from: "Sam",
  wrapping: { paper: "dots", ribbon: "navy", melody: "lullaby", tune: null },
  objects: [{ type: "letter", id: "lett0001", body: `Dear ${to}, a gift.`, signoff: "" }],
});

function setup() {
  let t = Date.UTC(2026, 11, 3, 12);
  const clock = { now: () => t, advance: (ms: number) => void (t += ms) };
  const giftBlobs = new MemoryBlobs();
  const senderBlobs = new MemoryBlobs();
  const giftsApp = createGiftsApp({ client: null, giftBlobs, mediaBlobs: new MemoryBlobs(), now: clock.now, clientIp: () => "203.0.113.1" });
  const app = createSendersApp({
    gifts: new GiftStore({ backend: giftBlobs, now: clock.now }),
    backend: senderBlobs,
    now: clock.now,
    clientIp: (r) => r.headers.get("x-test-ip") ?? "203.0.113.1",
    scryptCost: COST,
  });

  const saveGift = async (to: string) =>
    (await (await giftsApp.request("/", { method: "POST", body: JSON.stringify({ gift: GIFT(to) }) })).json()) as Required<SaveGiftResponse>;
  const newCode = async (ip?: string) => {
    const res = await app.request("/", { method: "POST", headers: ip ? { "x-test-ip": ip } : {} });
    expect(res.status).toBe(201);
    return ((await res.json()) as CreateSenderResponse).code;
  };
  const headers = (code: string | null, ip?: string): Record<string, string> => ({
    ...(code === null ? {} : { [GIFT_HEADERS.sender]: code }),
    ...(ip ? { "x-test-ip": ip } : {}),
  });
  const put = (code: string | null, gifts: unknown, ip?: string) =>
    app.request("/gifts", { method: "PUT", body: JSON.stringify({ gifts }), headers: headers(code, ip) });
  const list = (code: string | null, ip?: string) => app.request("/gifts", { headers: headers(code, ip) });
  const forget = (code: string | null) => app.request("/", { method: "DELETE", headers: headers(code) });

  return { app, giftsApp, clock, giftBlobs, senderBlobs, saveGift, newCode, put, list, forget };
}

const entry = (g: Required<SaveGiftResponse>, to = "whoever"): SenderGift => ({ id: g.id, to, createdAt: 0, ownerKey: g.ownerKey });

describe("sender codes", () => {
  it("come from 2048 distinct short words, four at a time: 44 bits", () => {
    expect(SENDER_WORDS).toHaveLength(2048);
    expect(new Set(SENDER_WORDS).size).toBe(2048);
    for (const w of SENDER_WORDS) expect(w).toMatch(/^[a-z]{3,8}$/);
    expect(Math.log2(SENDER_WORDS.length ** 4)).toBe(44);
    const code = newSenderCode();
    expect(code).toMatch(/^[a-z]+-[a-z]+-[a-z]+-[a-z]+$/);
    expect(code.split("-").every((w) => SENDER_WORDS.includes(w))).toBe(true);
    expect(new Set(Array.from({ length: 50 }, newSenderCode)).size).toBe(50);
  });

  it("are read leniently as typed, and strictly as words", () => {
    const [a, b, c, d] = SENDER_WORDS.slice(0, 4);
    const code = `${a}-${b}-${c}-${d}`;
    expect(normaliseSenderCode(code)).toBe(code);
    expect(normaliseSenderCode(`  ${a!.toUpperCase()} ${b}_${c}.${d} `)).toBe(code);
    expect(normaliseSenderCode(`${a}-${b}-${c}`)).toBeNull();
    expect(normaliseSenderCode(`${code}-${a}`)).toBeNull();
    expect(normaliseSenderCode(`${a}-${b}-${c}-notaword`)).toBeNull();
    expect(normaliseSenderCode("")).toBeNull();
    expect(normaliseSenderCode(undefined)).toBeNull();
  });

  it("derive the same id and key every time, with the default cost too", async () => {
    const code = newSenderCode();
    const one = await deriveCodeKeys(code);
    const two = await deriveCodeKeys(code);
    expect(one.lookupId).toMatch(/^[0-9a-f]{64}$/);
    expect(one.key).toHaveLength(32);
    expect(two).toEqual(one);
    expect((await deriveCodeKeys(newSenderCode())).lookupId).not.toBe(one.lookupId);
  });
});

describe("encryption of a list", () => {
  const gifts: SenderGift[] = [{ id: "abcdefghjk", to: "Ammi", createdAt: 1, ownerKey: "k".repeat(43) }];

  it("round-trips, and fails closed for a wrong key, another record or tampering", async () => {
    const keys = await deriveCodeKeys(newSenderCode(), COST);
    const sealed = encryptList(keys, gifts);
    expect(JSON.stringify(sealed)).not.toContain("Ammi");
    expect(JSON.stringify(sealed)).not.toContain("kkkk");
    expect(decryptList(keys, sealed)).toEqual(gifts);
    expect(encryptList(keys, gifts).iv).not.toBe(sealed.iv);

    const other = await deriveCodeKeys(newSenderCode(), COST);
    expect(decryptList(other, sealed)).toBeNull();
    expect(decryptList({ key: keys.key, lookupId: other.lookupId }, sealed)).toBeNull();
    const flipped = Buffer.from(sealed.data, "base64");
    flipped[0] = (flipped[0] ?? 0) ^ 1;
    expect(decryptList(keys, { ...sealed, data: flipped.toString("base64") })).toBeNull();
  });
});

describe("POST /api/senders", () => {
  it("makes a code and stores nothing readable about it", async () => {
    const s = setup();
    const code = await s.newCode();
    expect(normaliseSenderCode(code)).toBe(code);
    const [key, entry] = [...s.senderBlobs.entries][0]!;
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    const text = entry.json ?? "";
    for (const word of code.split("-")) expect(text).not.toContain(word);
    expect(JSON.parse(text)).toEqual({
      v: 1,
      createdAt: s.clock.now(),
      updatedAt: s.clock.now(),
      expiresAt: s.clock.now() + SENDER_TTL_MS,
      iv: expect.any(String),
      tag: expect.any(String),
      data: expect.any(String),
    });
  });

  it("limits new codes per visitor", async () => {
    const s = setup();
    for (let i = 0; i < 10; i++) await s.newCode();
    const res = await s.app.request("/", { method: "POST" });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    await s.newCode("198.51.100.2");
  });
});

describe("PUT and GET /api/senders/gifts", () => {
  it("keeps only gifts whose owner key is right, with to and createdAt from the gift itself", async () => {
    const s = setup();
    const code = await s.newCode();
    const ammi = await s.saveGift("Ammi");
    s.clock.advance(MINUTE);
    const nadia = await s.saveGift("Nadia");
    const someoneElses = await s.saveGift("Other");
    const res = await s.put(code, [
      entry(ammi, "Faked name"),
      entry(nadia),
      { ...entry(someoneElses), ownerKey: ammi.ownerKey },
      { id: "abcdefghjk", to: "x", createdAt: 0, ownerKey: "z".repeat(43) },
      { id: "not an id", to: "x", createdAt: 0, ownerKey: "bad" },
      // The same gift again with a wrong key does not undo the right one.
      { ...entry(nadia), ownerKey: someoneElses.ownerKey },
    ]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 2 });

    const got = (await (await s.list(code)).json()) as SenderGiftsResponse;
    expect(got.gifts).toEqual([
      { id: nadia.id, to: "Nadia", createdAt: s.clock.now(), ownerKey: nadia.ownerKey },
      { id: ammi.id, to: "Ammi", createdAt: s.clock.now() - MINUTE, ownerKey: ammi.ownerKey },
    ]);
    // Nothing readable about the gifts in the stored record.
    const stored = [...s.senderBlobs.entries.values()][0]!.json ?? "";
    for (const text of [ammi.id, ammi.ownerKey, "Ammi", "Nadia"]) expect(stored).not.toContain(text);
  });

  it("merges by gift id across saves, from any browser holding the code", async () => {
    const s = setup();
    const code = await s.newCode();
    const a = await s.saveGift("Ammi");
    const b = await s.saveGift("Nadia");
    expect(await (await s.put(code, [entry(a)])).json()).toEqual({ count: 1 });
    expect(await (await s.put(code.toUpperCase().replaceAll("-", " "), [entry(a), entry(b)], "198.51.100.7")).json()).toEqual({ count: 2 });
    expect(await (await s.put(code, [])).json()).toEqual({ count: 2 });
  });

  it("does not lose a save when two arrive at once", async () => {
    const s = setup();
    const code = await s.newCode();
    const a = await s.saveGift("Ammi");
    const b = await s.saveGift("Nadia");
    await Promise.all([s.put(code, [entry(a)]), s.put(code, [entry(b)])]);
    expect(((await (await s.list(code)).json()) as SenderGiftsResponse).gifts.map((g) => g.to).sort()).toEqual(["Ammi", "Nadia"]);
  });

  it("leaves out, and forgets, gifts that no longer exist", async () => {
    const s = setup();
    const code = await s.newCode();
    const a = await s.saveGift("Ammi");
    const b = await s.saveGift("Nadia");
    await s.put(code, [entry(a), entry(b)]);
    const deleted = await s.giftsApp.request(`/${a.id}`, { method: "DELETE", headers: { authorization: `Bearer ${a.ownerKey}` } });
    expect(deleted.status).toBe(204);
    expect(((await (await s.list(code)).json()) as SenderGiftsResponse).gifts.map((g) => g.id)).toEqual([b.id]);
    expect(await (await s.put(code, [])).json()).toEqual({ count: 1 });
  });

  it("starts empty for a new code", async () => {
    const s = setup();
    const code = await s.newCode();
    const res = await s.list(code);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ gifts: [] });
  });

  it("refuses a body that is not a list of at most 200, or too large", async () => {
    const s = setup();
    const code = await s.newCode();
    expect((await s.put(code, "nope")).status).toBe(400);
    const many = Array.from({ length: SENDER_LIMITS.gifts + 1 }, () => ({ id: "abcdefghjk", to: "x", createdAt: 0, ownerKey: "k".repeat(43) }));
    expect((await s.put(code, many)).status).toBe(400);
    const huge = await s.app.request("/gifts", {
      method: "PUT",
      body: JSON.stringify({ gifts: [], pad: "x".repeat(70_000) }),
      headers: { [GIFT_HEADERS.sender]: code },
    });
    expect(huge.status).toBe(413);
  });
});

describe("wrong codes", () => {
  it("answer 401 the same way for missing, malformed and unknown codes", async () => {
    const s = setup();
    const unknown = newSenderCode();
    for (const res of [await s.list(null), await s.list("not a code"), await s.list(unknown), await s.put(unknown, []), await s.forget(unknown)]) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unknown_code" });
    }
  });

  it("are limited to 10 per visitor in 10 minutes, even before a right one", async () => {
    const s = setup();
    const code = await s.newCode();
    for (let i = 0; i < 10; i++) expect((await s.list(i % 2 ? newSenderCode() : "garbage")).status).toBe(401);
    const blocked = await s.list(code);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "too_many_tries" });
    expect(blocked.headers.get("retry-after")).toBe("600");
    expect((await s.list(code, "198.51.100.9")).status).toBe(200);
    s.clock.advance(10 * MINUTE);
    expect((await s.list(code)).status).toBe(200);
  });

  it("do not count a request that sent no code at all", async () => {
    const s = setup();
    const code = await s.newCode();
    for (let i = 0; i < 15; i++) await s.list(null);
    expect((await s.list(code)).status).toBe(200);
  });
});

describe("DELETE /api/senders", () => {
  it("forgets the code and its list, and leaves the gifts alone", async () => {
    const s = setup();
    const code = await s.newCode();
    const a = await s.saveGift("Ammi");
    await s.put(code, [entry(a)]);
    const res = await s.forget(code);
    expect(res.status).toBe(204);
    expect(s.senderBlobs.entries.size).toBe(0);
    expect((await s.list(code)).status).toBe(401);
    expect((await s.giftsApp.request(`/${a.id}`)).status).toBe(200);
  });
});

describe("expiry", () => {
  it("keeps a list 30 days after the sender last saved to it, then forgets it", async () => {
    const s = setup();
    const code = await s.newCode();
    const a = await s.saveGift("Ammi");
    s.clock.advance(SENDER_TTL_MS - DAY);
    await s.put(code, [entry(a)]);
    s.clock.advance(SENDER_TTL_MS - 1);
    // The gift itself has expired by now: it is left out, and tidying it away does not renew the list.
    const late = await s.list(code);
    expect(late.status).toBe(200);
    expect(await late.json()).toEqual({ gifts: [] });
    s.clock.advance(1);
    expect((await s.list(code)).status).toBe(401);
    expect(s.senderBlobs.entries.size).toBe(0);
    expect(SENDER_TTL_MS).toBe(30 * DAY);
  });

  it("forgets a code never saved to 30 days after it was made", async () => {
    const s = setup();
    const code = await s.newCode();
    s.clock.advance(SENDER_TTL_MS - 1);
    expect((await s.list(code)).status).toBe(200);
    s.clock.advance(1);
    expect((await s.list(code)).status).toBe(401);
  });

  it("lets a list stored under the old 60 days go 30 days after it was last saved to", async () => {
    let now = Date.UTC(2026, 11, 3, 12);
    const backend = new MemoryBlobs();
    const keys = await deriveCodeKeys(newSenderCode(), COST);
    await new SenderStore({ backend, now: () => now, ttlMs: 60 * DAY }).create(keys);
    const store = new SenderStore({ backend, now: () => now });
    now += 30 * DAY - 1;
    expect(await store.open(keys)).toMatchObject({ gifts: [] });
    now += 1;
    expect(await store.open(keys)).toBeNull();
  });
});
