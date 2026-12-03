import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlobsRoomStore, STORED_VERSION } from "../../netlify/server/blobs-room-store.ts";
import { RoomHub } from "../../netlify/server/hub.ts";
import { newRoomRecord, type RoomRecord } from "../../netlify/server/room-store.ts";
import { FakeBlobs, FakeSocket, ROOM } from "./helpers.ts";

const DAY = 86_400_000;

function makeStore(blobs = new FakeBlobs()) {
  const warn = vi.fn();
  const store = new BlobsRoomStore({ backend: () => blobs, warn });
  return { store, blobs, warn };
}

function roomWithTear(id = ROOM): RoomRecord {
  const r = newRoomRecord(id, Date.now());
  r.events.push({ k: "tear", at: 0, s: 0, pts: [0.1, 0.1] });
  r.coordCount = 2;
  return r;
}

function addTear(r: RoomRecord): void {
  r.events.push({ k: "tear", at: r.events.length, s: 0, pts: [0.2, 0.2] });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("BlobsRoomStore loading", () => {
  it("loads a room once, even when hydrated concurrently, and recomputes coordCount", async () => {
    const { store, blobs } = makeStore();
    blobs.data.set(
      ROOM,
      JSON.stringify({
        v: STORED_VERSION,
        id: ROOM,
        createdAt: Date.now() - 1000,
        lastActiveAt: Date.now() - 500,
        expiresAt: Date.now() + DAY,
        phase: "open",
        events: [{ k: "tear", at: 1, s: 0, pts: [0.1, 0.2, 0.3, 0.4] }, { k: "note", at: 2, by: "p", text: "Thanks!" }],
        openerClientId: "opener-client",
      }),
    );
    await Promise.all([store.hydrate(ROOM), store.hydrate(ROOM), store.hydrate(ROOM)]);
    await store.hydrate(ROOM);
    expect(blobs.gets).toBe(1);
    expect(store.get(ROOM)).toMatchObject({ phase: "open", coordCount: 4, openerClientId: "opener-client" });
    expect(store.get(ROOM)?.events).toHaveLength(2);
  });

  it("treats a missing room as missing", async () => {
    const { store } = makeStore();
    await store.hydrate(ROOM);
    expect(store.get(ROOM)).toBeUndefined();
  });

  it("ignores records with an unknown version without deleting them", async () => {
    const { store, blobs } = makeStore();
    blobs.data.set(ROOM, JSON.stringify({ v: 99, id: ROOM }));
    await store.hydrate(ROOM);
    expect(store.get(ROOM)).toBeUndefined();
    expect(blobs.deletes).toEqual([]);
  });

  it("deletes and ignores expired records", async () => {
    const { store, blobs } = makeStore();
    const r = roomWithTear();
    store.put(r, "prompt");
    await store.flush();
    vi.setSystemTime(Date.now() + 31 * DAY);

    const later = makeStore(blobs).store;
    await later.hydrate(ROOM);
    expect(later.get(ROOM)).toBeUndefined();
    await vi.runAllTimersAsync();
    expect(blobs.deletes).toEqual([ROOM]);
  });

  it("lets a room stored under the old 60 days go 30 days after it was made", async () => {
    const { blobs } = makeStore();
    const made = Date.now();
    const stored = { v: STORED_VERSION, id: ROOM, createdAt: made, lastActiveAt: made, phase: "wrapped", events: [], openerClientId: null };
    blobs.data.set(ROOM, JSON.stringify({ ...stored, expiresAt: made + 60 * DAY }));
    vi.setSystemTime(made + 30 * DAY - 1);
    const early = makeStore(blobs).store;
    await early.hydrate(ROOM);
    expect(early.get(ROOM)).toBeDefined();

    vi.setSystemTime(made + 30 * DAY);
    const later = makeStore(blobs).store;
    await later.hydrate(ROOM);
    expect(later.get(ROOM)).toBeUndefined();
    await vi.runAllTimersAsync();
    expect(blobs.deletes).toEqual([ROOM]);
  });
});

describe("BlobsRoomStore writing", () => {
  it("stores a compact, versioned shape with an expiry 30 days out", async () => {
    const { store, blobs } = makeStore();
    const r = roomWithTear();
    r.openerClientId = "opener-client";
    store.put(r, "prompt");
    await store.flush();
    expect(blobs.stored(ROOM)).toEqual({
      v: STORED_VERSION,
      id: ROOM,
      createdAt: r.createdAt,
      lastActiveAt: r.lastActiveAt,
      expiresAt: r.createdAt + 30 * DAY,
      phase: "wrapped",
      events: r.events,
      openerClientId: "opener-client",
    });
  });

  it("does not write rooms with nothing in them", async () => {
    const { store, blobs } = makeStore();
    store.put(newRoomRecord(ROOM, Date.now()), "prompt");
    await vi.advanceTimersByTimeAsync(5000);
    await store.flush();
    expect(blobs.writes).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("writes within 250 ms after a prompt change", async () => {
    const { store, blobs } = makeStore();
    store.put(roomWithTear(), "prompt");
    await vi.advanceTimersByTimeAsync(249);
    expect(blobs.writes).toHaveLength(1);
  });

  it("coalesces tears into at most one write about every 2 s", async () => {
    const { store, blobs } = makeStore();
    const r = roomWithTear();
    store.put(r, "lazy");
    for (let t = 0; t < 5000; t += 100) {
      addTear(r);
      store.put(r, "lazy");
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(blobs.writes).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(blobs.writes).toHaveLength(3);
    expect((blobs.stored(ROOM)?.events as unknown[]).length).toBe(r.events.length);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("brings a pending lazy write forward when a prompt change arrives", async () => {
    const { store, blobs } = makeStore();
    const r = roomWithTear();
    store.put(r, "lazy");
    await vi.advanceTimersByTimeAsync(500);
    r.events.push({ k: "note", at: 1, by: "p", text: "Thank you" });
    store.put(r, "prompt");
    await vi.advanceTimersByTimeAsync(250);
    expect(blobs.writes).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never overlaps writes for a room and writes again if it changed meanwhile", async () => {
    const { store, blobs } = makeStore();
    let release: () => void = () => {};
    blobs.gate = new Promise<void>((ok) => (release = ok));
    const r = roomWithTear();
    store.put(r, "prompt");
    await vi.advanceTimersByTimeAsync(250);
    expect(blobs.inFlight).toBe(1);

    addTear(r);
    store.put(r, "prompt");
    await vi.advanceTimersByTimeAsync(1000);
    expect(blobs.maxInFlight).toBe(1);
    expect(blobs.writes).toHaveLength(0);

    blobs.gate = null;
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(blobs.writes).toHaveLength(2);
    expect(blobs.maxInFlight).toBe(1);
    expect((blobs.stored(ROOM)?.events as unknown[]).length).toBe(2);
  });

  it("writes promptly when a room settles with unsaved tears", async () => {
    const { store, blobs } = makeStore();
    store.put(roomWithTear(), "lazy");
    store.settle(ROOM);
    await vi.advanceTimersByTimeAsync(250);
    expect(blobs.writes).toHaveLength(1);
    store.settle(ROOM);
    await vi.advanceTimersByTimeAsync(5000);
    expect(blobs.writes).toHaveLength(1);
  });

  it("flush writes everything pending at once and leaves no timers", async () => {
    const { store, blobs } = makeStore();
    store.put(roomWithTear(ROOM), "lazy");
    store.put(roomWithTear("bcdefghjkm"), "lazy");
    await store.flush();
    expect(blobs.writes.sort()).toEqual([ROOM, "bcdefghjkm"]);
    expect(vi.getTimerCount()).toBe(0);
    await store.flush();
    expect(blobs.writes).toHaveLength(2);
  });

  it("evicts from memory without deleting the blob, but not while unsaved", async () => {
    const { store, blobs } = makeStore();
    store.put(roomWithTear(), "lazy");
    store.evict(ROOM);
    expect(store.get(ROOM)).toBeDefined();
    await store.flush();
    store.evict(ROOM);
    expect(store.get(ROOM)).toBeUndefined();
    expect(blobs.deletes).toEqual([]);
    await store.hydrate(ROOM);
    expect(store.get(ROOM)?.events).toHaveLength(1);
  });
});

describe("BlobsRoomStore fallback", () => {
  it("keeps working in memory when the backend cannot be created, warning once", async () => {
    const warn = vi.fn();
    const store = new BlobsRoomStore({
      backend: () => {
        throw new Error("MissingBlobsEnvironmentError");
      },
      warn,
    });
    await store.hydrate(ROOM);
    const r = roomWithTear();
    store.put(r, "prompt");
    await store.hydrate("bcdefghjkm");
    await vi.advanceTimersByTimeAsync(5000);
    await store.flush();
    expect(store.get(ROOM)).toBe(r);
    expect(store.isDurable()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("stops using the backend after a failed read, so it never overwrites what it could not load", async () => {
    const { store, blobs, warn } = makeStore();
    blobs.failGet = true;
    await store.hydrate(ROOM);
    store.put(roomWithTear(), "prompt");
    await vi.advanceTimersByTimeAsync(1000);
    expect(blobs.writes).toEqual([]);
    expect(store.isDurable()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("drops pending writes after a failed write and keeps the room in memory", async () => {
    const { store, blobs, warn } = makeStore();
    blobs.failSet = true;
    const r = roomWithTear();
    store.put(r, "prompt");
    await vi.advanceTimersByTimeAsync(250);
    addTear(r);
    store.put(r, "prompt");
    await store.flush();
    expect(warn).toHaveBeenCalledOnce();
    expect(store.get(ROOM)?.events).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("rooms survive a restart", () => {
  it("gives a giver who connects later, on a new process, the full log", async () => {
    const blobs = new FakeBlobs();
    const first = new RoomHub({ store: new BlobsRoomStore({ backend: () => blobs }) });
    await first.prepare(ROOM);
    const opener = new FakeSocket();
    const conn = first.connect(ROOM, opener);
    const send = (m: unknown) => conn.message(JSON.stringify(m));
    send({ t: "hello", clientId: "opener-client-1", role: "opener", name: "Rae" });
    send({ t: "tear", s: 0, pts: [0.1, 0.1, 0.2, 0.2] });
    send({ t: "phase", phase: "open" });
    send({ t: "react", kind: "heart" });
    send({ t: "note", text: "Thank you so much!" });
    conn.close();
    await vi.advanceTimersByTimeAsync(250);
    expect(blobs.writes.length).toBeGreaterThan(0);

    vi.setSystemTime(Date.now() + 3 * DAY);
    const second = new RoomHub({ store: new BlobsRoomStore({ backend: () => blobs }) });
    await second.prepare(ROOM);
    const giver = new FakeSocket();
    second.connect(ROOM, giver).message(JSON.stringify({ t: "hello", clientId: "giver-client-1", role: "watcher", name: "Gil" }));
    const welcome = giver.last("welcome");
    expect(welcome?.phase).toBe("open");
    expect(welcome?.events.map((e) => e.k)).toEqual(["phase", "tear", "phase", "react", "note"]);
    expect(welcome?.now).toBeGreaterThanOrEqual(3 * DAY);

    // The seat is still bound to the recipient after the restart.
    const rival = new FakeSocket();
    second.connect(ROOM, rival).message(JSON.stringify({ t: "hello", clientId: "rival-client-1", role: "opener", name: "R" }));
    expect(rival.last("error")?.code).toBe("opener_taken");
  });

  it("shutdown stops taking messages and flushes pending writes", async () => {
    const blobs = new FakeBlobs();
    const hub = new RoomHub({ store: new BlobsRoomStore({ backend: () => blobs }) });
    const socket = new FakeSocket();
    const conn = hub.connect(ROOM, socket);
    conn.message(JSON.stringify({ t: "hello", clientId: "opener-client-1", role: "opener", name: "Rae" }));
    conn.message(JSON.stringify({ t: "tear", s: 0, pts: [0.1, 0.1] }));
    await hub.shutdown();
    expect(blobs.writes).toEqual([ROOM]);
    const before = socket.raw.length;
    conn.message(JSON.stringify({ t: "ping" }));
    expect(socket.raw.length).toBe(before);
  });
});

describe("BlobsRoomStore remove", () => {
  it("deletes a stored room and cancels a write that was still waiting", async () => {
    const { store, blobs } = makeStore();
    store.put(roomWithTear(), "prompt");
    await store.flush();
    expect(blobs.stored(ROOM)).toBeDefined();
    const r = store.get(ROOM)!;
    addTear(r);
    store.put(r, "lazy");
    await store.remove(ROOM);
    expect(store.get(ROOM)).toBeUndefined();
    expect(blobs.stored(ROOM)).toBeUndefined();
    expect(blobs.deletes).toEqual([ROOM]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(blobs.stored(ROOM)).toBeUndefined();
  });

  it("waits for a write already under way, so it cannot bring the room back", async () => {
    const { store, blobs } = makeStore();
    let open!: () => void;
    blobs.gate = new Promise((resolve) => (open = resolve));
    store.put(roomWithTear(), "prompt");
    await vi.advanceTimersByTimeAsync(500);
    expect(blobs.inFlight).toBe(1);
    const removing = store.remove(ROOM);
    open();
    await removing;
    expect(blobs.stored(ROOM)).toBeUndefined();
  });

  it("waits for a load under way, so a hydrate cannot bring it back either", async () => {
    const { store, blobs } = makeStore();
    blobs.data.set(ROOM, JSON.stringify({ v: 1, id: ROOM, createdAt: Date.now(), lastActiveAt: Date.now(), expiresAt: Date.now() + DAY, phase: "open", events: [], openerClientId: "x" }));
    const loading = store.hydrate(ROOM);
    await store.remove(ROOM);
    await loading;
    expect(store.get(ROOM)).toBeUndefined();
    expect(blobs.stored(ROOM)).toBeUndefined();
  });
});

describe("BlobsRoomStore reading rooms written with hashed seats", () => {
  it("keeps their log and reads them as having no opener yet", async () => {
    const { store, blobs } = makeStore();
    blobs.data.set(
      ROOM,
      JSON.stringify({ v: 1, id: ROOM, createdAt: Date.now(), lastActiveAt: Date.now(), expiresAt: Date.now() + DAY, phase: "open", events: [{ k: "phase", at: 2, phase: "open" }], openers: ["hash"] }),
    );
    await store.hydrate(ROOM);
    expect(store.get(ROOM)).toMatchObject({ phase: "open", openerClientId: null });
    expect(store.get(ROOM)?.events).toHaveLength(1);
  });
});
