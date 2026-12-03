import type { Phase, RoomEvent } from "../../shared/protocol.ts";

export interface RoomRecord {
  id: string;
  /** Epoch ms on the server clock; event `at` values count from here. */
  createdAt: number;
  /** Epoch ms of the last join, leave or logged event. */
  lastActiveAt: number;
  phase: Phase;
  events: RoomEvent[];
  /** Coordinates held by tear events, for the per-room memory budget. */
  coordCount: number;
  /** Private clientId that holds the opener seat, once claimed. */
  openerClientId: string | null;
}

/** How soon a change should reach durable storage. */
export type Urgency = "prompt" | "lazy";

/**
 * Where room records live. Reads are synchronous so room logic stays simple:
 * a durable store keeps rooms in memory, fetches one in `hydrate`, and writes
 * changes back in the background after `put`.
 */
export interface RoomStore {
  /** Makes a stored room readable through `get`, if it exists. */
  hydrate(id: string): Promise<void>;
  get(id: string): RoomRecord | undefined;
  /** Adds a record, or reports that one changed. Tears are "lazy", the rest "prompt". */
  put(record: RoomRecord, urgency?: Urgency): void;
  /** The room's last socket left: write pending changes soon. */
  settle(id: string): void;
  /** Forgets a room from memory; durable copies stay. May refuse while a write is pending. */
  evict(id: string): void;
  /** Deletes a room for good, from memory and durable storage, cancelling pending writes. */
  remove(id: string): Promise<void>;
  /** Writes every pending change now. */
  flush(): Promise<void>;
  /** False when rooms only live in this process's memory. */
  isDurable(): boolean;
  size(): number;
  values(): Iterable<RoomRecord>;
}

export class MemoryRoomStore implements RoomStore {
  private readonly rooms = new Map<string, RoomRecord>();

  hydrate(): Promise<void> {
    return Promise.resolve();
  }

  get(id: string): RoomRecord | undefined {
    return this.rooms.get(id);
  }

  put(record: RoomRecord): void {
    this.rooms.set(record.id, record);
  }

  settle(): void {}

  evict(id: string): void {
    this.rooms.delete(id);
  }

  remove(id: string): Promise<void> {
    this.rooms.delete(id);
    return Promise.resolve();
  }

  flush(): Promise<void> {
    return Promise.resolve();
  }

  isDurable(): boolean {
    return false;
  }

  size(): number {
    return this.rooms.size;
  }

  values(): Iterable<RoomRecord> {
    return this.rooms.values();
  }
}

export function newRoomRecord(id: string, now: number): RoomRecord {
  return {
    id,
    createdAt: now,
    lastActiveAt: now,
    phase: "wrapped",
    events: [],
    coordCount: 0,
    openerClientId: null,
  };
}

export function countCoords(events: readonly RoomEvent[]): number {
  let n = 0;
  for (const e of events) if (e.k === "tear") n += e.pts.length;
  return n;
}
