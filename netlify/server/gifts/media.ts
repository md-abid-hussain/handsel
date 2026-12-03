/**
 * Photos and voice notes the giver uploads. The type is decided from the
 * file's first bytes, never from the request's Content-Type, so only real
 * JPEG/PNG/WebP images and WebM/Ogg/MP4/AAC audio are ever stored or served
 * (no SVG, no HTML).
 *
 * Layout in the `gift-media` store: `data/<key>` holds the bytes and
 * `meta/<key>` a small JSON record. Expiry lives in the JSON record, so
 * extending it when a gift is saved rewrites a few bytes, not the file.
 */
import { GIFT_LIMITS, type MediaKind } from "../../../shared/gift.ts";
import type { BlobsBackend } from "./blobs.ts";

export const MEDIA_KEY_LENGTH = 24;
export const MEDIA_KEY_PATTERN = /^[a-z0-9]{24}$/;
const HOUR = 3_600_000;
/** Uploads that no saved gift refers to are kept this long. */
export const UNCLAIMED_TTL_MS = 24 * HOUR;

export const MEDIA_LIMITS: Record<MediaKind, number> = {
  photo: GIFT_LIMITS.photoBytes,
  voice: GIFT_LIMITS.voiceBytes,
};

export interface Sniffed {
  kind: MediaKind;
  contentType: string;
}

/** ISO-BMFF brands of still images (AVIF, HEIF), which also start with `ftyp`. */
const IMAGE_BRANDS = new Set(["avif", "avis", "heic", "heix", "heim", "heis", "hevc", "mif1", "msf1"]);

const ascii = (bytes: Uint8Array, from: number, length: number) =>
  String.fromCharCode(...bytes.subarray(from, from + length));

/** The media type from a file's magic bytes, or null for anything not accepted. */
export function sniffMedia(bytes: Uint8Array): Sniffed | null {
  if (bytes.length < 12) return null;
  const b = (i: number) => bytes[i] ?? -1;
  // JPEG: FF D8 FF
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return { kind: "photo", contentType: "image/jpeg" };
  // PNG: 89 'PNG' CR LF 1A LF
  if (b(0) === 0x89 && ascii(bytes, 1, 3) === "PNG" && b(4) === 0x0d && b(5) === 0x0a && b(6) === 0x1a && b(7) === 0x0a) {
    return { kind: "photo", contentType: "image/png" };
  }
  // WebP: 'RIFF' size 'WEBP'
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return { kind: "photo", contentType: "image/webp" };
  // WebM: EBML header whose DocType is "webm" (what browsers' recorders write).
  if (b(0) === 0x1a && b(1) === 0x45 && b(2) === 0xdf && b(3) === 0xa3) {
    return ascii(bytes, 4, 60).includes("webm") ? { kind: "voice", contentType: "audio/webm" } : null;
  }
  // Ogg: 'OggS'
  if (ascii(bytes, 0, 4) === "OggS") return { kind: "voice", contentType: "audio/ogg" };
  // MP4 / M4A: a box size, then 'ftyp' (what Safari's recorder writes). Not the image formats that share it.
  if (ascii(bytes, 4, 4) === "ftyp") {
    return IMAGE_BRANDS.has(ascii(bytes, 8, 4)) ? null : { kind: "voice", contentType: "audio/mp4" };
  }
  // Raw AAC in ADTS frames: 12-bit sync word, layer 00.
  if (b(0) === 0xff && (b(1) & 0xf6) === 0xf0) return { kind: "voice", contentType: "audio/aac" };
  return null;
}

export type ReadResult = { ok: true; bytes: Uint8Array } | { ok: false; reason: "too_large" | "empty" };

/**
 * Reads a request body, giving up as soon as it passes `max` bytes, so an
 * oversize upload is never held in memory beyond the cap.
 */
export async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<ReadResult> {
  if (!body) return { ok: false, reason: "empty" };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return { ok: false, reason: "too_large" };
    }
    chunks.push(value);
  }
  if (total === 0) return { ok: false, reason: "empty" };
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { ok: true, bytes };
}

const KEY_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function newMediaKey(): string {
  const limit = 256 - (256 % KEY_ALPHABET.length);
  let key = "";
  while (key.length < MEDIA_KEY_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(48))) {
      if (b >= limit) continue;
      key += KEY_ALPHABET[b % KEY_ALPHABET.length];
      if (key.length === MEDIA_KEY_LENGTH) break;
    }
  }
  return key;
}

export interface MediaMeta {
  v: 1;
  key: string;
  kind: MediaKind;
  contentType: string;
  size: number;
  createdAt: number;
  expiresAt: number;
  /** The gifts that use this file, once saved. */
  giftIds?: string[];
  /** Older records name a single gift. */
  giftId?: string;
}

/** The gifts a file belongs to. */
export function claimants(meta: MediaMeta): string[] {
  return meta.giftIds ?? (meta.giftId ? [meta.giftId] : []);
}

function parseMeta(raw: unknown, key: string): MediaMeta | null {
  if (typeof raw !== "object" || raw === null) return null;
  const m = raw as Partial<MediaMeta>;
  if (m.v !== 1 || m.key !== key || (m.kind !== "photo" && m.kind !== "voice")) return null;
  if (typeof m.contentType !== "string" || typeof m.size !== "number") return null;
  if (typeof m.createdAt !== "number" || typeof m.expiresAt !== "number") return null;
  return m as MediaMeta;
}

export interface MediaStoreOptions {
  backend: BlobsBackend;
  now?: () => number;
  newKey?: () => string;
  /** How often expired uploads are swept, at most. */
  sweepEveryMs?: number;
  /** Expired files removed per sweep, at most. */
  sweepBatch?: number;
}

export type MediaProblem = "missing" | "wrong_kind";

export class MediaStore {
  private readonly backend: BlobsBackend;
  private readonly now: () => number;
  private readonly newKey: () => string;
  private readonly sweepEveryMs: number;
  private readonly sweepBatch: number;
  private lastSweep = 0;
  private sweeping: Promise<void> | null = null;

  constructor(options: MediaStoreOptions) {
    this.backend = options.backend;
    this.now = options.now ?? Date.now;
    this.newKey = options.newKey ?? newMediaKey;
    this.sweepEveryMs = options.sweepEveryMs ?? HOUR;
    this.sweepBatch = options.sweepBatch ?? 200;
  }

  /** Stores a sniffed file for a day, until a saved gift claims it. */
  async put(bytes: Uint8Array, sniffed: Sniffed): Promise<MediaMeta> {
    const createdAt = this.now();
    const meta: MediaMeta = {
      v: 1,
      key: this.newKey(),
      kind: sniffed.kind,
      contentType: sniffed.contentType,
      size: bytes.byteLength,
      createdAt,
      expiresAt: createdAt + UNCLAIMED_TTL_MS,
    };
    await this.backend.setBytes(`data/${meta.key}`, bytes, {
      kind: meta.kind,
      contentType: meta.contentType,
      size: meta.size,
      createdAt: meta.createdAt,
    });
    await this.backend.setJSON(`meta/${meta.key}`, meta);
    this.maybeSweep();
    return meta;
  }

  /** The record for a live (not expired) file, or null. */
  async meta(key: string): Promise<MediaMeta | null> {
    if (!MEDIA_KEY_PATTERN.test(key)) return null;
    const found = await this.backend.getJSON(`meta/${key}`);
    const meta = found ? parseMeta(found.value, key) : null;
    if (!meta || meta.expiresAt <= this.now()) return null;
    return meta;
  }

  async bytes(key: string): Promise<Uint8Array | null> {
    if (!MEDIA_KEY_PATTERN.test(key)) return null;
    return this.backend.getBytes(`data/${key}`);
  }

  /** Why these files cannot go into a gift, by key; empty when they all can. */
  async check(wanted: ReadonlyArray<{ key: string; kind: MediaKind }>): Promise<Map<string, MediaProblem>> {
    const problems = new Map<string, MediaProblem>();
    await Promise.all(
      wanted.map(async ({ key, kind }) => {
        const meta = await this.meta(key);
        if (!meta) problems.set(key, "missing");
        else if (meta.kind !== kind) problems.set(key, "wrong_kind");
      }),
    );
    return problems;
  }

  /**
   * Keeps files for as long as the gifts that use them, and notes each gift
   * (a file can be in two gifts, say when a save was retried). Never shortens
   * a file's life.
   */
  async claim(keys: readonly string[], giftId: string, expiresAt: number): Promise<void> {
    await Promise.all(
      [...new Set(keys)].map(async (key) => {
        const meta = await this.meta(key);
        if (!meta) return;
        const giftIds = claimants(meta);
        if (giftIds.includes(giftId) && meta.expiresAt >= expiresAt) return;
        const next: MediaMeta = {
          ...meta,
          expiresAt: Math.max(meta.expiresAt, expiresAt),
          giftIds: giftIds.includes(giftId) ? giftIds : [...giftIds, giftId],
        };
        delete next.giftId;
        await this.backend.setJSON(`meta/${key}`, next);
      }),
    );
  }

  /**
   * A deleted gift lets go of its files: each file no other gift uses is
   * deleted for good, bytes and record. Missing files are skipped.
   */
  async release(keys: readonly string[], giftId: string): Promise<void> {
    await Promise.all(
      [...new Set(keys)].map(async (key) => {
        if (!MEDIA_KEY_PATTERN.test(key)) return;
        const found = await this.backend.getJSON(`meta/${key}`);
        const meta = found ? parseMeta(found.value, key) : null;
        const others = meta ? claimants(meta).filter((id) => id !== giftId) : [];
        if (meta && others.length > 0) {
          const next: MediaMeta = { ...meta, giftIds: others };
          delete next.giftId;
          await this.backend.setJSON(`meta/${key}`, next);
          return;
        }
        await this.backend.delete(`data/${key}`);
        await this.backend.delete(`meta/${key}`);
      }),
    );
  }

  /** Removes expired files, a batch at a time, at most once per `sweepEveryMs`. */
  sweep(): Promise<void> {
    if (this.sweeping) return this.sweeping;
    this.lastSweep = this.now();
    this.sweeping = this.runSweep()
      .catch((error: unknown) => console.warn("[gift-media] sweep failed", error instanceof Error ? error.name : error))
      .finally(() => {
        this.sweeping = null;
      });
    return this.sweeping;
  }

  private maybeSweep(): void {
    if (this.now() - this.lastSweep >= this.sweepEveryMs) void this.sweep();
  }

  private async runSweep(): Promise<void> {
    const now = this.now();
    let removed = 0;
    let checked = 0;
    for (const metaKey of await this.backend.list("meta/")) {
      // Bounded work per sweep; the next one carries on.
      if (removed >= this.sweepBatch || ++checked > this.sweepBatch * 5) break;
      const key = metaKey.slice("meta/".length);
      const found = await this.backend.getJSON(metaKey);
      const meta = found ? parseMeta(found.value, key) : null;
      if (meta && meta.expiresAt > now) continue;
      await this.backend.delete(`data/${key}`);
      await this.backend.delete(metaKey);
      removed++;
    }
  }
}
