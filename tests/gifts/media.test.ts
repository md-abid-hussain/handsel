import { describe, expect, it } from "vitest";
import { GIFT_LIMITS, type Gift } from "../../shared/gift.ts";
import { MemoryBlobs } from "../../netlify/server/gifts/blobs.ts";
import { MediaStore, readCapped, sniffMedia, UNCLAIMED_TTL_MS } from "../../netlify/server/gifts/media.ts";
import { parseRange } from "../../netlify/server/gifts/routes-media.ts";
import { setup } from "./helpers.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Builds a file from byte arrays and ASCII strings, padded with zeros. */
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
const PNG = file([[0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a], "IHDR"]);
const WEBP = file(["RIFF", [0x24, 0, 0, 0], "WEBPVP8 "]);
const WEBM = file([[0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84], "webm"]);
const OGG = file(["OggS", [0x00, 0x02]]);
const M4A = file([[0, 0, 0, 0x20], "ftypM4A ", [0, 0, 0, 0], "M4A isom"]);
const ADTS = file([[0xff, 0xf1, 0x50, 0x80]]);

describe("sniffMedia", () => {
  it("recognises the accepted formats from their first bytes", () => {
    expect(sniffMedia(JPEG)).toEqual({ kind: "photo", contentType: "image/jpeg" });
    expect(sniffMedia(PNG)).toEqual({ kind: "photo", contentType: "image/png" });
    expect(sniffMedia(WEBP)).toEqual({ kind: "photo", contentType: "image/webp" });
    expect(sniffMedia(WEBM)).toEqual({ kind: "voice", contentType: "audio/webm" });
    expect(sniffMedia(OGG)).toEqual({ kind: "voice", contentType: "audio/ogg" });
    expect(sniffMedia(M4A)).toEqual({ kind: "voice", contentType: "audio/mp4" });
    expect(sniffMedia(ADTS)).toEqual({ kind: "voice", contentType: "audio/aac" });
  });

  it("rejects everything else, SVG and HTML included", () => {
    const rejects = {
      svg: file(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>']),
      svgWithBom: file([[0xef, 0xbb, 0xbf], "<svg>"]),
      html: file(["<!doctype html><script>alert(1)</script>"]),
      gif: file(["GIF89a"]),
      mp3Tagged: file(["ID3", [3, 0]]),
      mp3Frame: file([[0xff, 0xfb, 0x90, 0x00]]),
      wav: file(["RIFF", [0, 0, 0, 0], "WAVEfmt "]),
      avif: file([[0, 0, 0, 0x1c], "ftypavif"]),
      heic: file([[0, 0, 0, 0x18], "ftypheic"]),
      matroska: file([[0x1a, 0x45, 0xdf, 0xa3, 0x93, 0x42, 0x82, 0x88], "matroska"]),
      pdf: file(["%PDF-1.7"]),
      zeros: file([]),
    };
    for (const [name, bytes] of Object.entries(rejects)) expect(sniffMedia(bytes), name).toBeNull();
    expect(sniffMedia(Uint8Array.of(0xff, 0xd8, 0xff))).toBeNull();
  });
});

describe("readCapped", () => {
  it("stops reading as soon as the body passes the cap", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(16 * 1024);
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    expect(await readCapped(endless, 100_000)).toEqual({ ok: false, reason: "too_large" });
    expect(pulled).toBeLessThanOrEqual(100_000 + 3 * chunk.byteLength);
  });

  it("returns the whole body when it fits, and says when it is empty", async () => {
    const result = await readCapped(new Response(JPEG).body, 1000);
    expect(result).toEqual({ ok: true, bytes: JPEG });
    expect(await readCapped(new Response(new Uint8Array(0)).body, 1000)).toEqual({ ok: false, reason: "empty" });
    expect(await readCapped(null, 1000)).toEqual({ ok: false, reason: "empty" });
  });
});

describe("POST /uploads", () => {
  it("stores a photo under a random 24-character key with its metadata", async () => {
    const { upload, media, stored, clock } = setup();
    // The Content-Type header is ignored: the bytes say JPEG.
    const res = await upload("photo", JPEG, { headers: { "content-type": "image/svg+xml" } });
    expect(res.status).toBe(201);
    const { key } = (await res.json()) as { key: string };
    expect(key).toMatch(/^[a-z0-9]{24}$/);
    expect(stored(`meta/${key}`, media)).toEqual({
      v: 1,
      key,
      kind: "photo",
      contentType: "image/jpeg",
      size: JPEG.byteLength,
      createdAt: clock.now(),
      expiresAt: clock.now() + DAY,
    });
    const data = media.entries.get(`data/${key}`);
    expect(data?.bytes).toEqual(JPEG);
    expect(data?.metadata).toEqual({ kind: "photo", contentType: "image/jpeg", size: JPEG.byteLength, createdAt: clock.now() });
  });

  it("accepts each voice format", async () => {
    const { upload } = setup();
    for (const bytes of [WEBM, OGG, M4A, ADTS]) expect((await upload("voice", bytes)).status).toBe(201);
  });

  it("rejects the wrong kind, other types and a bad kind parameter", async () => {
    const { upload, media } = setup();
    expect((await upload("voice", JPEG)).status).toBe(415);
    expect((await upload("photo", WEBM)).status).toBe(415);
    const svg = await upload("photo", file(["<svg onload=alert(1)>"]), { headers: { "content-type": "image/jpeg" } });
    expect(svg.status).toBe(415);
    expect(await svg.json()).toEqual({ error: "unsupported_type" });
    expect((await upload("video", JPEG)).status).toBe(400);
    expect((await upload("photo", new Uint8Array(0))).status).toBe(400);
    expect(media.entries.size).toBe(0);
  });

  it("caps sizes per kind", async () => {
    const { upload } = setup();
    const atCap = new Uint8Array(GIFT_LIMITS.photoBytes);
    atCap.set(JPEG);
    expect((await upload("photo", atCap)).status).toBe(201);
    const over = new Uint8Array(GIFT_LIMITS.photoBytes + 1);
    over.set(JPEG);
    const res = await upload("photo", over);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "too_large", maxBytes: GIFT_LIMITS.photoBytes });
    const voice = new Uint8Array(GIFT_LIMITS.voiceBytes);
    voice.set(OGG);
    expect((await upload("voice", voice)).status).toBe(201);
  });

  it("refuses a declared length over the cap without reading the body", async () => {
    const { app } = setup();
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(JPEG);
      },
    });
    const res = await app.request("/uploads?kind=photo", {
      method: "POST",
      body,
      headers: { "content-length": String(GIFT_LIMITS.photoBytes + 1) },
      duplex: "half",
    } as RequestInit);
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThanOrEqual(1);
  });

  it("allows 20 uploads per 10 minutes per visitor", async () => {
    const { upload, clock } = setup();
    for (let i = 0; i < 20; i++) expect((await upload("photo", JPEG)).status).toBe(201);
    const limited = await upload("photo", JPEG);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("600");
    expect((await upload("photo", JPEG, { ip: "198.51.100.4" })).status).toBe(201);
    clock.advance(10 * 60_000);
    expect((await upload("photo", JPEG)).status).toBe(201);
  });

  it("stops all uploads at the daily cap", async () => {
    const { upload } = setup({ uploadDailyCap: 2 });
    expect((await upload("photo", JPEG)).status).toBe(201);
    expect((await upload("voice", JPEG)).status).toBe(415);
    expect((await upload("photo", PNG)).status).toBe(201);
    expect((await upload("photo", WEBP, { ip: "198.51.100.4" })).status).toBe(429);
  });
});

describe("GET /media/:key", () => {
  async function uploaded(kind = "photo", bytes = JPEG) {
    const s = setup();
    const { key } = (await (await s.upload(kind, bytes)).json()) as { key: string };
    return { ...s, key };
  }

  it("serves the bytes with safe, long-lived caching headers", async () => {
    const { app, key } = await uploaded();
    const res = await app.request(`/media/${key}`);
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "image/jpeg",
      "content-length": String(JPEG.byteLength),
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
      "content-security-policy": "default-src 'none'; sandbox",
      // An hour, not a year: a deleted file must stop being served.
      "cache-control": "public, max-age=3600",
      "netlify-cdn-cache-control": "public, max-age=3600",
      "netlify-cache-tag": `gift-media,media-${key}`,
      "accept-ranges": "bytes",
    });
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
  });

  it("answers byte ranges, which Safari uses for audio, without caching them at the edge", async () => {
    const { app, key } = await uploaded("voice", M4A);
    const first = await app.request(`/media/${key}`, { headers: { range: "bytes=0-7" } });
    expect(first.status).toBe(206);
    expect(first.headers.get("content-range")).toBe(`bytes 0-7/${M4A.byteLength}`);
    expect(first.headers.get("content-type")).toBe("audio/mp4");
    expect(first.headers.get("netlify-cdn-cache-control")).toBe("no-store");
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(M4A.slice(0, 8));
    const tail = await app.request(`/media/${key}`, { headers: { range: "bytes=-4" } });
    expect(new Uint8Array(await tail.arrayBuffer())).toEqual(M4A.slice(-4));
    const bad = await app.request(`/media/${key}`, { headers: { range: "bytes=9999-" } });
    expect(bad.status).toBe(416);
    expect(bad.headers.get("content-range")).toBe(`bytes */${M4A.byteLength}`);
  });

  it("is 404, and not cached, for unknown, malformed and expired keys", async () => {
    const { app, key, clock } = await uploaded();
    for (const path of ["/media/" + "z".repeat(24), "/media/short", "/media/" + key.toUpperCase()]) {
      const res = await app.request(path);
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("netlify-cdn-cache-control")).toBeNull();
    }
    clock.advance(UNCLAIMED_TTL_MS);
    expect((await app.request(`/media/${key}`)).status).toBe(404);
  });
});

describe("media in saved gifts", () => {
  const giftWith = (objects: Gift["objects"]): Gift => ({
    v: 1,
    to: "Ammi",
    from: "Sam",
    wrapping: { paper: "dots", ribbon: "navy", melody: "lullaby", tune: null },
    objects,
  });

  it("keeps a gift's photos and voice note for as long as the gift", async () => {
    const { app, post, upload, media, stored, clock } = setup();
    const photo = ((await (await upload("photo", PNG)).json()) as { key: string }).key;
    const voice = ((await (await upload("voice", OGG)).json()) as { key: string }).key;
    const gift = giftWith([
      { type: "photos", id: "pho1", title: "Us", photos: [{ key: photo, caption: "The pier" }] },
      { type: "voice", id: "voi1", title: "", key: voice, seconds: 9 },
    ]);
    const res = await post("/", { gift });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const expiresAt = stored(id)?.expiresAt;
    for (const key of [photo, voice]) {
      expect(stored(`meta/${key}`, media)).toMatchObject({ expiresAt, giftIds: [id] });
    }

    // Kept as long as the gift: 30 days.
    clock.advance(GIFT_LIMITS.keepDays * DAY - HOUR);
    expect((await app.request(`/media/${photo}`)).status).toBe(200);
    expect((await app.request(`/media/${voice}`)).status).toBe(200);
    clock.advance(HOUR);
    expect((await app.request(`/media/${photo}`)).status).toBe(404);
  });

  it("rejects missing, expired or wrong-kind media with 400", async () => {
    const { post, upload, clock } = setup();
    const photo = ((await (await upload("photo", JPEG)).json()) as { key: string }).key;
    const voice = ((await (await upload("voice", WEBM)).json()) as { key: string }).key;

    const wrongKind = giftWith([{ type: "photos", id: "pho1", title: "", photos: [{ key: voice, caption: "" }] }]);
    const res = await post("/", { gift: wrongKind });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_media", issues: [{ path: "gift.objects.0.photos.0.key", code: "wrong_kind" }] });

    const missing = giftWith([{ type: "voice", id: "voi1", title: "", key: "q".repeat(24), seconds: 5 }]);
    expect(await (await post("/", { gift: missing })).json()).toEqual({
      error: "bad_media",
      issues: [{ path: "gift.objects.0.key", code: "missing" }],
    });

    clock.advance(UNCLAIMED_TTL_MS);
    const expired = giftWith([{ type: "photos", id: "pho1", title: "", photos: [{ key: photo, caption: "" }] }]);
    expect((await post("/", { gift: expired })).status).toBe(400);
  });
});

describe("MediaStore sweeping", () => {
  it("removes expired uploads but keeps claimed ones", async () => {
    let now = 0;
    const blobs = new MemoryBlobs();
    const store = new MediaStore({ backend: blobs, now: () => now, sweepEveryMs: HOUR });
    const sniffed = { kind: "photo", contentType: "image/jpeg" } as const;
    const loose = await store.put(JPEG, sniffed);
    const kept = await store.put(JPEG, sniffed);
    await store.claim([kept.key], "abcdefghjk", 60 * DAY);
    await store.sweep();
    expect(blobs.has(`data/${loose.key}`)).toBe(true);

    now = DAY + 1;
    await store.sweep();
    expect(blobs.has(`data/${loose.key}`)).toBe(false);
    expect(blobs.has(`meta/${loose.key}`)).toBe(false);
    expect(blobs.has(`data/${kept.key}`)).toBe(true);
    expect(await store.meta(kept.key)).toMatchObject({ giftIds: ["abcdefghjk"] });
  });

  it("never shortens a file's life when claimed again", async () => {
    const store = new MediaStore({ backend: new MemoryBlobs(), now: () => 0 });
    const meta = await store.put(JPEG, { kind: "photo", contentType: "image/jpeg" });
    await store.claim([meta.key], "abcdefghjk", 60 * DAY);
    await store.claim([meta.key], "bcdefghjkm", 2 * DAY);
    expect((await store.meta(meta.key))?.expiresAt).toBe(60 * DAY);
  });
});

describe("parseRange", () => {
  it("reads single ranges", () => {
    expect(parseRange(undefined, 10)).toBeNull();
    expect(parseRange("bytes=0-0", 10)).toEqual({ start: 0, end: 0 });
    expect(parseRange("bytes=2-", 10)).toEqual({ start: 2, end: 9 });
    expect(parseRange("bytes=5-100", 10)).toEqual({ start: 5, end: 9 });
    expect(parseRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    for (const bad of ["bytes=10-", "bytes=5-2", "bytes=-0", "bytes=-", "items=0-1", "bytes=0-1,4-5"]) {
      expect(parseRange(bad, 10), bad).toBe("invalid");
    }
  });
});
