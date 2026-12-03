/**
 * Senders' lists, in the Blobs store `senders`. Each record is keyed by the
 * id derived from its code and holds only dates and the encrypted list
 * (AES-256-GCM, with the id as associated data, so a list cannot be moved
 * to another record). Nothing in a record is readable without the code.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { SENDER_LIMITS, SenderGift } from "../../../shared/gift.ts";
import type { BlobsBackend } from "../gifts/blobs.ts";
import type { CodeKeys } from "./code.ts";

const DAY = 86_400_000;
export const SENDER_TTL_MS = SENDER_LIMITS.keepDays * DAY;

const StoredSender = z.object({
  v: z.literal(1),
  createdAt: z.number(),
  updatedAt: z.number(),
  expiresAt: z.number(),
  iv: z.string(),
  tag: z.string(),
  data: z.string(),
});
type StoredSender = z.infer<typeof StoredSender>;

const List = z.object({ gifts: z.array(SenderGift) });

function aad(lookupId: string): Buffer {
  return Buffer.from(`tear-here sender v1 ${lookupId}`, "utf8");
}

export function encryptList(keys: CodeKeys, gifts: SenderGift[]): { iv: string; tag: string; data: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys.key, iv);
  cipher.setAAD(aad(keys.lookupId));
  const data = Buffer.concat([cipher.update(JSON.stringify({ gifts }), "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

/** The list, or null when the key is wrong or the record was tampered with. */
export function decryptList(keys: CodeKeys, sealed: { iv: string; tag: string; data: string }): SenderGift[] | null {
  try {
    const decipher = createDecipheriv("aes-256-gcm", keys.key, Buffer.from(sealed.iv, "base64"));
    decipher.setAAD(aad(keys.lookupId));
    decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
    const text = Buffer.concat([decipher.update(Buffer.from(sealed.data, "base64")), decipher.final()]).toString("utf8");
    const parsed = List.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.gifts : null;
  } catch {
    return null;
  }
}

export interface OpenedList {
  gifts: SenderGift[];
  createdAt: number;
  expiresAt: number;
  etag: string | null;
}

export interface SenderStoreOptions {
  backend: BlobsBackend;
  now?: () => number;
  ttlMs?: number;
}

export class SenderConflictError extends Error {
  constructor() {
    super("sender list kept changing");
    this.name = "SenderConflictError";
  }
}

export class SenderStore {
  private readonly backend: BlobsBackend;
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(options: SenderStoreOptions) {
    this.backend = options.backend;
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? SENDER_TTL_MS;
  }

  /** Stores an empty list for a new code; false if that id is already taken. */
  async create(keys: CodeKeys): Promise<boolean> {
    const now = this.now();
    const record: StoredSender = { v: 1, createdAt: now, updatedAt: now, expiresAt: now + this.ttlMs, ...encryptList(keys, []) };
    return this.backend.setJSON(keys.lookupId, record, { ifNew: true });
  }

  /** The list for these keys, or null when there is none (unknown, expired or unreadable). */
  async open(keys: CodeKeys): Promise<OpenedList | null> {
    const found = await this.backend.getJSON(keys.lookupId);
    if (!found) return null;
    const parsed = StoredSender.safeParse(found.value);
    if (!parsed.success) return null;
    // A list stored under a longer keep goes when the current one says.
    const expiresAt = Math.min(parsed.data.expiresAt, parsed.data.updatedAt + this.ttlMs);
    if (expiresAt <= this.now()) {
      this.backend.delete(keys.lookupId).catch(() => {});
      return null;
    }
    const gifts = decryptList(keys, parsed.data);
    if (!gifts) return null;
    return { gifts, createdAt: parsed.data.createdAt, expiresAt, etag: found.etag };
  }

  /**
   * Rewrites the list through `change`, only over the version it read
   * (retried when someone else wrote first). With `renew` (a sender saving
   * to it) the list is kept another `keepDays`; without (the server tidying
   * it) its expiry stays. Null when the list is gone.
   */
  async update(
    keys: CodeKeys,
    change: (gifts: SenderGift[]) => SenderGift[],
    { renew = true }: { renew?: boolean } = {},
  ): Promise<SenderGift[] | null> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const opened = await this.open(keys);
      if (!opened) return null;
      const gifts = change(opened.gifts);
      const now = this.now();
      const record: StoredSender = {
        v: 1,
        createdAt: opened.createdAt,
        updatedAt: now,
        expiresAt: renew ? now + this.ttlMs : opened.expiresAt,
        ...encryptList(keys, gifts),
      };
      const written = await this.backend.setJSON(keys.lookupId, record, opened.etag ? { ifMatch: opened.etag } : undefined);
      if (written) return gifts;
    }
    throw new SenderConflictError();
  }

  async remove(keys: CodeKeys): Promise<void> {
    await this.backend.delete(keys.lookupId);
  }
}
