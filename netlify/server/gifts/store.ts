/**
 * Saved gifts: one JSON record per gift in the Blobs store `gifts`, keyed by
 * the gift id (the same id as the gift's live room). A record holds the public
 * gift, a private part (ticket codes, links and hashed answers) that is never
 * sent out, and the gift's state (coupons redeemed, tickets unlocked).
 *
 * State changes are written only if the record has not changed since it was
 * read (Blobs ETags), and retried otherwise, so two redeems cannot overwrite
 * each other even across server instances.
 */
import { z } from "zod";
import { Gift, GIFT_LIMITS, type GiftState } from "../../../shared/gift.ts";
import type { BlobsBackend } from "./blobs.ts";
import { isRoomId, newRoomId } from "../ids.ts";
import { AnswerHash, GiftSecret, newSalt, sealGift } from "./secrets.ts";

const DAY = 86_400_000;
export const GIFT_TTL_MS = GIFT_LIMITS.keepDays * DAY;

const StateSchema = z.object({
  redeemed: z.record(z.string(), z.array(z.number().int().min(0))),
  unlocked: z.array(z.string()),
});

/** What is stored. `secret` and `state` are missing on records saved before they existed. */
export const StoredGift = z.object({
  v: z.literal(1),
  id: z.string(),
  gift: Gift,
  createdAt: z.number().finite(),
  expiresAt: z.number().finite(),
  secret: GiftSecret.optional(),
  state: StateSchema.optional(),
  /** Salted hash of the sender's key; missing on gifts saved before deletion existed. */
  owner: AnswerHash.nullable().optional(),
  /** Places taken in a gift with an openLimit: salted hashes of browsers' client ids. */
  places: z.object({ salt: z.string(), hashes: z.array(z.string()) }).optional(),
});
export type StoredGift = z.infer<typeof StoredGift>;

/** A loaded record, always sealed and with every part present. */
export interface GiftRecord {
  v: 1;
  id: string;
  gift: Gift;
  createdAt: number;
  expiresAt: number;
  secret: GiftSecret;
  state: GiftState;
  /** null: saved before senders had keys, so it cannot be deleted by its sender. */
  owner: AnswerHash | null;
  places: Places;
}

export interface Places {
  salt: string;
  hashes: string[];
}

export function emptyState(): GiftState {
  return { redeemed: {}, unlocked: [] };
}

/** Milliseconds of `gift.openAt`, or null when there is no time lock. */
export function openAtMs(gift: Gift): number | null {
  if (!gift.openAt) return null;
  const t = Date.parse(gift.openAt);
  return Number.isFinite(t) ? t : null;
}

export interface GiftStoreOptions {
  backend: BlobsBackend;
  now?: () => number;
  ttlMs?: number;
  newId?: () => string;
}

export class GiftConflictError extends Error {
  constructor() {
    super("gift record kept changing");
    this.name = "GiftConflictError";
  }
}

export class GiftStore {
  private readonly backend: BlobsBackend;
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly newId: () => string;
  /** One state change at a time per gift in this process. */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(options: GiftStoreOptions) {
    this.backend = options.backend;
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? GIFT_TTL_MS;
    this.newId = options.newId ?? (() => newRoomId());
  }

  /** When a gift saved now would expire: kept `keepDays` past its opening time. */
  expiryFor(gift: Gift): number {
    const now = this.now();
    return Math.max(now, openAtMs(gift) ?? now) + this.ttlMs;
  }

  /** Stores a new gift (already sealed) under a fresh id. */
  async create(gift: Gift, secret: GiftSecret, owner: AnswerHash | null = null): Promise<GiftRecord> {
    const createdAt = this.now();
    for (let attempt = 0; attempt < 5; attempt++) {
      const record: GiftRecord = {
        v: 1,
        id: this.newId(),
        gift,
        createdAt,
        expiresAt: this.expiryFor(gift),
        secret,
        state: emptyState(),
        owner,
        places: { salt: newSalt(), hashes: [] },
      };
      if (await this.backend.setJSON(record.id, record, { ifNew: true })) return record;
    }
    throw new GiftConflictError();
  }

  /** The gift, or null when the id is unknown, the record is malformed, or it has expired. */
  async load(id: string): Promise<GiftRecord | null> {
    return (await this.read(id))?.record ?? null;
  }

  /**
   * Applies `change` to the stored record and writes the result, retrying if
   * the record changed in between. `change` returns null for "nothing to do".
   * Resolves to null when the gift does not exist.
   */
  update(id: string, change: (record: GiftRecord) => GiftRecord | null): Promise<{ record: GiftRecord; changed: boolean } | null> {
    return this.enqueue(id, () => this.applyChange(id, change));
  }

  /** Deletes a gift record for good: the gift, its secrets, state, owner hash and places. */
  remove(id: string): Promise<void> {
    if (!isRoomId(id)) return Promise.resolve();
    return this.enqueue(id, () => this.backend.delete(id));
  }

  /** One change at a time per gift in this process. */
  private enqueue<T>(id: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(id) ?? Promise.resolve();
    const run = previous.then(task);
    // The queue holds a promise that never rejects, so a failed change cannot go unhandled.
    const tail = run.then(
      () => {},
      () => {},
    );
    this.queues.set(id, tail);
    void tail.then(() => {
      if (this.queues.get(id) === tail) this.queues.delete(id);
    });
    return run;
  }

  private async applyChange(id: string, change: (record: GiftRecord) => GiftRecord | null) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const found = await this.read(id);
      if (!found) return null;
      const next = change(found.record);
      if (!next) return { record: found.record, changed: false };
      const condition = found.etag ? { ifMatch: found.etag } : undefined;
      if (await this.backend.setJSON(id, next, condition)) return { record: next, changed: true };
    }
    throw new GiftConflictError();
  }

  private async read(id: string): Promise<{ record: GiftRecord; etag: string | null } | null> {
    if (!isRoomId(id)) return null;
    const found = await this.backend.getJSON(id);
    if (!found) return null;
    const parsed = StoredGift.safeParse(found.value);
    if (!parsed.success || parsed.data.id !== id) return null;
    const stored = parsed.data;
    // A gift stored under a longer keep goes when the current one says.
    const expiresAt = Math.min(stored.expiresAt, Math.max(stored.createdAt, openAtMs(stored.gift) ?? stored.createdAt) + this.ttlMs);
    if (expiresAt <= this.now()) {
      this.backend.delete(id).catch(() => {});
      return null;
    }
    // Records saved before sealing existed get sealed on the way out.
    const sealed = sealGift(stored.gift, {}, stored.secret ?? { tickets: {} });
    const record: GiftRecord = {
      v: 1,
      id,
      gift: sealed.gift,
      createdAt: stored.createdAt,
      expiresAt,
      secret: sealed.secret,
      state: stored.state ?? emptyState(),
      owner: stored.owner ?? null,
      places: stored.places ?? { salt: newSalt(), hashes: [] },
    };
    return { record, etag: found.etag };
  }
}
