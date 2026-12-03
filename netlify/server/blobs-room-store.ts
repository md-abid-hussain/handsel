import { GIFT_LIMITS } from "../../shared/gift.ts";
import { PHASES, type Phase, type RoomEvent } from "../../shared/protocol.ts";
import type { BlobBackend } from "./blob-backend.ts";
import { countCoords, type RoomRecord, type RoomStore, type Urgency } from "./room-store.ts";

export const STORED_VERSION = 1;
const DAY = 86_400_000;

/** The JSON kept per room. Only what is needed to rebuild a RoomRecord. */
export interface StoredRoom {
  v: typeof STORED_VERSION;
  id: string;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
  phase: Phase;
  events: RoomEvent[];
  openerClientId: string | null;
}

export interface BlobsRoomStoreOptions {
  /** Creates the backend on first use; may throw outside the Netlify runtime. */
  backend: () => BlobBackend;
  now?: () => number;
  /** Delay before writing after a phase, reaction, note or the last socket leaving. */
  promptMs?: number;
  /** Delay before writing tears; writes stay this far apart while tearing goes on. */
  lazyMs?: number;
  /** Stored rooms expire this long after creation. */
  ttlMs?: number;
  warn?: (message: string, error: unknown) => void;
}

interface Entry {
  record: RoomRecord;
  dirty: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  dueAt: number;
  writing: Promise<void> | null;
  /** A timer fired during a write; write again as soon as it ends. */
  again: boolean;
}

/**
 * Rooms in memory, written to Netlify Blobs in the background. If Blobs
 * fails once (missing environment, failed read or write), it logs one
 * warning and keeps working from memory only.
 */
export class BlobsRoomStore implements RoomStore {
  private readonly rooms = new Map<string, Entry>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly makeBackend: () => BlobBackend;
  private readonly now: () => number;
  private readonly promptMs: number;
  private readonly lazyMs: number;
  private readonly ttlMs: number;
  private readonly warn: (message: string, error: unknown) => void;
  private backend: BlobBackend | null = null;
  private degraded = false;

  constructor(options: BlobsRoomStoreOptions) {
    this.makeBackend = options.backend;
    this.now = options.now ?? Date.now;
    this.promptMs = options.promptMs ?? 200;
    this.lazyMs = options.lazyMs ?? 2000;
    this.ttlMs = options.ttlMs ?? GIFT_LIMITS.keepDays * DAY;
    this.warn =
      options.warn ??
      ((message, error) => console.warn(message, error instanceof Error ? `${error.name}: ${error.message}` : error));
  }

  hydrate(id: string): Promise<void> {
    if (this.rooms.has(id) || this.degraded) return Promise.resolve();
    let pending = this.loading.get(id);
    if (!pending) {
      pending = this.load(id).finally(() => this.loading.delete(id));
      this.loading.set(id, pending);
    }
    return pending;
  }

  get(id: string): RoomRecord | undefined {
    return this.rooms.get(id)?.record;
  }

  put(record: RoomRecord, urgency: Urgency = "prompt"): void {
    let entry = this.rooms.get(record.id);
    if (entry) entry.record = record;
    else this.rooms.set(record.id, (entry = newEntry(record)));
    // Rooms with nothing in them are recreated on demand; not worth a write.
    if (this.degraded || (record.events.length === 0 && record.openerClientId === null)) return;
    entry.dirty = true;
    this.schedule(entry, urgency === "prompt" ? this.promptMs : this.lazyMs);
  }

  settle(id: string): void {
    const entry = this.rooms.get(id);
    if (entry?.dirty) this.schedule(entry, this.promptMs);
  }

  evict(id: string): void {
    const entry = this.rooms.get(id);
    if (entry && !entry.dirty && !entry.writing && entry.timer === null) this.rooms.delete(id);
  }

  /**
   * Deletes a room for good. Waits for a load or write already under way, so
   * neither can bring the room back after the delete.
   */
  async remove(id: string): Promise<void> {
    const loading = this.loading.get(id);
    if (loading) await loading;
    const entry = this.rooms.get(id);
    if (entry) {
      if (entry.timer !== null) clearTimeout(entry.timer);
      entry.timer = null;
      entry.dirty = false;
      entry.again = false;
      this.rooms.delete(id);
      // `writing` never rejects (write() catches), so this only waits.
      if (entry.writing) await entry.writing;
    }
    const backend = this.connect();
    if (!backend) return;
    try {
      await backend.delete(id);
    } catch (err) {
      this.degrade(err);
    }
  }

  async flush(): Promise<void> {
    for (;;) {
      const writes: Promise<void>[] = [];
      for (const entry of this.rooms.values()) {
        if (entry.timer !== null) {
          clearTimeout(entry.timer);
          entry.timer = null;
        }
        if (!entry.writing) this.write(entry);
        if (entry.writing) writes.push(entry.writing);
      }
      if (writes.length === 0) return;
      await Promise.all(writes);
    }
  }

  isDurable(): boolean {
    return !this.degraded;
  }

  size(): number {
    return this.rooms.size;
  }

  *values(): Iterable<RoomRecord> {
    for (const entry of this.rooms.values()) yield entry.record;
  }

  // ---- Internals ---------------------------------------------------------

  private async load(id: string): Promise<void> {
    const backend = this.connect();
    if (!backend) return;
    let raw: unknown;
    try {
      raw = await backend.get(id);
    } catch (err) {
      return this.degrade(err);
    }
    if (this.rooms.has(id)) return;
    const stored = decodeRoom(raw);
    if (!stored) return;
    // A room stored under a longer keep goes when the current one says.
    if (Math.min(stored.expiresAt, stored.createdAt + this.ttlMs) <= this.now()) {
      backend.delete(id).catch(() => {});
      return;
    }
    this.rooms.set(id, newEntry(toRecord(stored)));
  }

  /** Arms the room's single timer, keeping whichever deadline is sooner. */
  private schedule(entry: Entry, delay: number): void {
    const due = this.now() + delay;
    if (entry.timer !== null) {
      if (entry.dueAt <= due) return;
      clearTimeout(entry.timer);
    }
    entry.dueAt = due;
    entry.timer = setTimeout(() => {
      entry.timer = null;
      this.write(entry);
    }, delay);
  }

  /** Starts a write unless one is running; never two at once for a room. */
  private write(entry: Entry): void {
    if (entry.writing) {
      entry.again = true;
      return;
    }
    if (!entry.dirty) return;
    const backend = this.connect();
    if (!backend) return;
    entry.dirty = false;
    const snapshot = encodeRoom(entry.record, this.ttlMs);
    entry.writing = Promise.resolve()
      .then(() => backend.set(snapshot.id, snapshot))
      .catch((err: unknown) => this.degrade(err))
      .finally(() => {
        entry.writing = null;
        if (entry.again) {
          entry.again = false;
          this.write(entry);
        }
      });
  }

  private connect(): BlobBackend | null {
    if (this.degraded) return null;
    if (!this.backend) {
      try {
        this.backend = this.makeBackend();
      } catch (err) {
        this.degrade(err);
        return null;
      }
    }
    return this.backend;
  }

  private degrade(err: unknown): void {
    if (this.degraded) return;
    this.degraded = true;
    this.warn("[rooms] Netlify Blobs is unavailable; rooms are kept in memory only.", err);
    for (const entry of this.rooms.values()) {
      if (entry.timer !== null) clearTimeout(entry.timer);
      entry.timer = null;
      entry.dirty = false;
      entry.again = false;
    }
  }
}

function newEntry(record: RoomRecord): Entry {
  return { record, dirty: false, timer: null, dueAt: 0, writing: null, again: false };
}

export function encodeRoom(record: RoomRecord, ttlMs: number): StoredRoom {
  return {
    v: STORED_VERSION,
    id: record.id,
    createdAt: record.createdAt,
    lastActiveAt: record.lastActiveAt,
    expiresAt: record.createdAt + ttlMs,
    phase: record.phase,
    // Events are never changed once logged, so a shallow copy is a snapshot.
    events: record.events.slice(),
    openerClientId: record.openerClientId,
  };
}

/**
 * The stored room, or null when it is missing, malformed or another version.
 * A missing `openerClientId` reads as "no opener yet", so a room keeps its log.
 */
export function decodeRoom(raw: unknown): StoredRoom | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== STORED_VERSION) return null;
  const { id, createdAt, lastActiveAt, expiresAt, phase, events, openerClientId } = r;
  if (typeof id !== "string") return null;
  if (typeof createdAt !== "number" || typeof lastActiveAt !== "number" || typeof expiresAt !== "number") return null;
  if (!PHASES.some((p) => p === phase) || !Array.isArray(events)) return null;
  if (openerClientId !== undefined && openerClientId !== null && typeof openerClientId !== "string") return null;
  return {
    v: STORED_VERSION,
    id,
    createdAt,
    lastActiveAt,
    expiresAt,
    phase: phase as Phase,
    events: events as RoomEvent[],
    openerClientId: typeof openerClientId === "string" ? openerClientId : null,
  };
}

function toRecord(stored: StoredRoom): RoomRecord {
  return {
    id: stored.id,
    createdAt: stored.createdAt,
    lastActiveAt: stored.lastActiveAt,
    phase: stored.phase,
    events: stored.events,
    coordCount: countCoords(stored.events),
    openerClientId: stored.openerClientId,
  };
}
