import { describe, expect, it, vi } from "vitest";
import type { Gift, LoadGiftResponse, SaveGiftResponse } from "../../shared/gift.ts";
import { setup } from "./helpers.ts";

const MINUTE = 60_000;

function file(parts: Array<number[] | string>, size = 64): Uint8Array<ArrayBuffer> {
  const bytes: number[] = [];
  for (const part of parts) {
    if (typeof part === "string") for (const ch of part) bytes.push(ch.charCodeAt(0));
    else bytes.push(...part);
  }
  while (bytes.length < size) bytes.push(0);
  return Uint8Array.from(bytes);
}
const JPEG = file([[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], "JFIF"]);
const OGG = file(["OggS", [0x00, 0x02]]);

const giftWith = (objects: Gift["objects"]): Gift => ({
  v: 1,
  to: "Ammi",
  from: "Sam",
  wrapping: { paper: "dots", ribbon: "navy", melody: "lullaby", tune: null },
  objects,
});

const LETTER: Gift["objects"][number] = { type: "letter", id: "lett0001", body: "Dear Ammi, happy birthday.", signoff: "" };
const TICKET: Gift["objects"][number] = {
  type: "ticket",
  id: "tick0001",
  title: "Spa",
  detail: "",
  code: "SPA-SECRET-1",
  url: "",
  when: "",
  lock: { kind: "question", question: "Where did we meet?" },
};

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

async function savedWithMedia(options: Parameters<typeof setup>[0] = {}) {
  const deleted: string[] = [];
  const s = setup({ onGiftDeleted: (id) => void deleted.push(id), ...options });
  const photo = ((await (await s.upload("photo", JPEG)).json()) as { key: string }).key;
  const voice = ((await (await s.upload("voice", OGG)).json()) as { key: string }).key;
  const gift = giftWith([
    LETTER,
    TICKET,
    { type: "photos", id: "pho1", title: "", photos: [{ key: photo, caption: "" }] },
    { type: "voice", id: "voi1", title: "", key: voice, seconds: 9 },
  ]);
  const res = await s.post("/", { gift, answers: { tick0001: "The pier" } });
  expect(res.status).toBe(201);
  const body = (await res.json()) as SaveGiftResponse;
  const del = (key: string | null, ip?: string) =>
    s.app.request(`/${body.id}`, {
      method: "DELETE",
      headers: { ...(key === null ? {} : bearer(key)), ...(ip ? { "x-test-ip": ip } : {}) },
    });
  return { ...s, id: body.id, ownerKey: body.ownerKey!, photo, voice, deleted, del };
}

describe("saving gives the sender a key", () => {
  it("returns an unguessable key once and keeps only a salted hash", async () => {
    const s = await savedWithMedia();
    expect(s.ownerKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const record = JSON.stringify(s.stored(s.id));
    expect(record).not.toContain(s.ownerKey);
    expect(s.stored(s.id)?.owner).toEqual({ salt: expect.any(String), hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    // Every save gets its own key.
    const other = (await (await s.post("/", { gift: giftWith([LETTER]) })).json()) as SaveGiftResponse;
    expect(other.ownerKey).not.toBe(s.ownerKey);
  });
});

describe("DELETE /:id", () => {
  it("removes the gift, its secrets, state, room and files for good", async () => {
    const s = await savedWithMedia();
    await s.post(`/${s.id}/unlock`, { objectId: "tick0001", answer: "the pier" });
    expect(s.media.has(`data/${s.photo}`)).toBe(true);

    const res = await s.del(s.ownerKey);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");

    expect(s.blobs.has(s.id)).toBe(false);
    expect(s.deleted).toEqual([s.id]);
    for (const key of [s.photo, s.voice]) {
      expect(s.media.has(`data/${key}`)).toBe(false);
      expect(s.media.has(`meta/${key}`)).toBe(false);
    }
    // Everything answers as for a gift that never existed.
    expect((await s.app.request(`/${s.id}`)).status).toBe(404);
    expect((await s.app.request(`/media/${s.photo}`)).status).toBe(404);
    expect((await s.app.request(`/media/${s.voice}`)).status).toBe(404);
    expect((await s.post(`/${s.id}/unlock`, { objectId: "tick0001", answer: "the pier" })).status).toBe(404);
    expect((await s.post(`/${s.id}/redeem`, { objectId: "x", index: 0 })).status).toBe(404);
  });

  it("is not an error the second time", async () => {
    const s = await savedWithMedia();
    expect((await s.del(s.ownerKey)).status).toBe(204);
    expect((await s.del(s.ownerKey)).status).toBe(204);
    expect(s.deleted).toEqual([s.id]);
  });

  it("refuses a missing or malformed key the same way whether or not the gift exists", async () => {
    const s = await savedWithMedia();
    for (const path of [`/${s.id}`, "/abcdefghjk"]) {
      const variants: Array<Record<string, string>> = [{}, { authorization: "Basic abc" }, { authorization: "Bearer short" }];
      for (const headers of variants) {
        const res = await s.app.request(path, { method: "DELETE", headers });
        expect(res.status).toBe(401);
        expect(res.headers.get("www-authenticate")).toBe("Bearer");
        expect(await res.json()).toEqual({ error: "unauthorized" });
      }
    }
    expect(s.blobs.has(s.id)).toBe(true);
  });

  it("refuses a wrong key, keeps the gift, and limits tries per visitor", async () => {
    const s = await savedWithMedia();
    const wrong = "x".repeat(43);
    for (let i = 0; i < 10; i++) {
      const res = await s.del(wrong);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "wrong_key" });
    }
    const blocked = await s.del(s.ownerKey);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "too_many_tries" });
    expect(blocked.headers.get("retry-after")).toBe("600");
    expect(s.blobs.has(s.id)).toBe(true);
    // Another visitor, or the same one later, is not held up.
    expect((await s.del(s.ownerKey, "198.51.100.3")).status).toBe(204);
  });

  it("lets the tries come back after ten minutes", async () => {
    const s = await savedWithMedia();
    for (let i = 0; i < 10; i++) await s.del("y".repeat(43));
    s.clock.advance(10 * MINUTE);
    expect((await s.del(s.ownerKey)).status).toBe(204);
  });

  it("answers 204 for an id that never existed, revealing nothing GET does not", async () => {
    const s = setup();
    const res = await s.app.request("/abcdefghjk", { method: "DELETE", headers: bearer("z".repeat(43)) });
    expect(res.status).toBe(204);
  });

  it("cannot delete a gift saved before keys existed", async () => {
    const s = setup();
    await s.blobs.setJSON("bcdefghjkm", {
      v: 1,
      id: "bcdefghjkm",
      gift: giftWith([LETTER]),
      createdAt: s.clock.now(),
      expiresAt: s.clock.now() + MINUTE * 60,
    });
    const res = await s.app.request("/bcdefghjkm", { method: "DELETE", headers: bearer("z".repeat(43)) });
    expect(res.status).toBe(403);
    expect((await s.app.request("/bcdefghjkm")).status).toBe(200);
  });

  it("keeps a file that another gift still uses, and deletes it with the last one", async () => {
    const s = setup();
    const photo = ((await (await s.upload("photo", JPEG)).json()) as { key: string }).key;
    const gift = giftWith([{ type: "photos", id: "pho1", title: "", photos: [{ key: photo, caption: "" }] }]);
    const a = (await (await s.post("/", { gift })).json()) as SaveGiftResponse;
    const b = (await (await s.post("/", { gift })).json()) as SaveGiftResponse;
    const del = (g: SaveGiftResponse) => s.app.request(`/${g.id}`, { method: "DELETE", headers: bearer(g.ownerKey!) });

    expect((await del(a)).status).toBe(204);
    expect((await s.app.request(`/media/${photo}`)).status).toBe(200);
    expect(((await (await s.app.request(`/${b.id}`)).json()) as LoadGiftResponse).gift.objects).toHaveLength(1);
    expect((await del(b)).status).toBe(204);
    expect((await s.app.request(`/media/${photo}`)).status).toBe(404);
  });

  it("fails without losing the gift when the room cannot be deleted, so it can be tried again", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    const s = await savedWithMedia({
      onGiftDeleted: () => {
        if (fail) throw new Error("hub down");
      },
    });
    expect((await s.del(s.ownerKey)).status).toBe(500);
    expect((await s.app.request(`/${s.id}`)).status).toBe(200);
    fail = false;
    expect((await s.del(s.ownerKey)).status).toBe(204);
    expect((await s.app.request(`/${s.id}`)).status).toBe(404);
    error.mockRestore();
  });
});
