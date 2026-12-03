import { describe, expect, it } from "vitest";
import { LIMITS } from "../../shared/protocol.ts";
import { CLOSE_CODES } from "../../netlify/server/close-codes.ts";
import { MemoryRoomStore, type RoomRecord, type RoomStore, type Urgency } from "../../netlify/server/room-store.ts";
import { ROOM, ROOM_B, setup } from "./helpers.ts";

const OPENER = "opener-client-1";
const ALICE = "alice-client-1";
const BOB = "bob-client-1";

describe("RoomHub joining", () => {
  it("welcomes with you, peers, phase, log and room time", () => {
    const { join, clock } = setup();
    const opener = join(OPENER, "opener", "  Olive ");
    const first = opener.socket.last("welcome");
    expect(first).toMatchObject({ you: { name: "Olive", role: "opener" }, peers: [], phase: "wrapped", events: [], now: 0 });
    expect(first?.you.id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(first?.you.hue).toBeGreaterThanOrEqual(0);
    expect(first?.you.hue).toBeLessThan(360);

    clock.advance(5000);
    const watcher = join(ALICE, "watcher", "Alice");
    const welcome = watcher.socket.last("welcome");
    expect(welcome?.now).toBe(5000);
    expect(welcome?.peers).toEqual([first?.you]);
    expect(opener.socket.last("peer-join")?.peer).toEqual(welcome?.you);
  });

  it("never sends the private clientId to anyone", () => {
    const { join } = setup();
    const opener = join(OPENER, "opener");
    const watcher = join(ALICE);
    for (const raw of [...opener.socket.raw, ...watcher.socket.raw]) {
      expect(raw).not.toContain(OPENER);
      expect(raw).not.toContain(ALICE);
    }
  });

  it("derives the same peer id for the same client, and a different one per room", () => {
    const { join } = setup();
    const a = join(ALICE).socket.last("welcome")?.you.id;
    const again = join(ALICE).socket.last("welcome")?.you.id;
    const other = join(ALICE, "watcher", "Ann", ROOM_B).socket.last("welcome")?.you.id;
    expect(again).toBe(a);
    expect(other).not.toBe(a);
  });

  it("requires hello first and rejects a second hello", () => {
    const { connect } = setup();
    const c = connect();
    c.send({ t: "ping" });
    expect(c.socket.last("error")?.code).toBe("bad_message");
    c.send({ t: "hello", clientId: ALICE, role: "watcher", name: "A" });
    expect(c.socket.last("welcome")).toBeDefined();
    c.send({ t: "hello", clientId: ALICE, role: "watcher", name: "A" });
    expect(c.socket.of("error")).toHaveLength(2);
  });

  it("broadcasts peer-leave when someone disconnects", () => {
    const { join, hub } = setup();
    const opener = join(OPENER, "opener");
    const watcher = join(ALICE);
    const id = watcher.socket.last("welcome")?.you.id;
    watcher.conn.close();
    expect(opener.socket.last("peer-leave")).toEqual({ t: "peer-leave", id });
    expect(hub.stats()).toMatchObject({ sockets: 1, liveRooms: 1 });
    opener.conn.close();
    expect(hub.stats()).toMatchObject({ sockets: 0, liveRooms: 0, rooms: 1 });
  });
});

describe("RoomHub opener seat", () => {
  it("gives the seat to the first opener and makes later ones watchers", () => {
    const { join, hub } = setup();
    join(OPENER, "opener");
    const rival = join(BOB, "opener");
    expect(rival.socket.last("error")?.code).toBe("opener_taken");
    expect(rival.socket.last("welcome")?.you.role).toBe("watcher");
    expect(hub.info(ROOM)).toMatchObject({ hasOpener: true, watchers: 1 });
  });

  it("lets the same clientId reclaim the seat after reconnecting, and nobody else", () => {
    const { join, hub } = setup();
    const opener = join(OPENER, "opener");
    opener.conn.close();
    expect(hub.info(ROOM).hasOpener).toBe(false);

    const rival = join(BOB, "opener");
    expect(rival.socket.last("welcome")?.you.role).toBe("watcher");
    const back = join(OPENER, "opener");
    expect(back.socket.of("error")).toHaveLength(0);
    expect(back.socket.last("welcome")?.you.role).toBe("opener");
  });

  it("replaces an older socket for the same clientId without leave/join noise", () => {
    const { join, hub } = setup();
    const watcher = join(ALICE);
    const first = join(OPENER, "opener");
    watcher.socket.clear();

    const second = join(OPENER, "opener");
    expect(first.socket.closed?.code).toBe(CLOSE_CODES.replaced);
    expect(second.socket.last("welcome")?.you.role).toBe("opener");
    expect(second.socket.last("welcome")?.peers).toHaveLength(1);
    // The old socket's close event arrives later; it must not announce a leave.
    first.conn.close();
    expect(watcher.socket.messages).toEqual([]);
    expect(hub.stats().sockets).toBe(2);
    expect(hub.info(ROOM)).toMatchObject({ hasOpener: true, watchers: 1 });
  });

  it("announces a replacement whose name changed as a peer update", () => {
    const { join } = setup();
    const opener = join(OPENER, "opener");
    join(ALICE, "watcher", "Alice");
    opener.socket.clear();
    join(ALICE, "watcher", "Alice B");
    expect(opener.socket.of("peer-join").map((m) => m.peer.name)).toEqual(["Alice B"]);
    expect(opener.socket.of("peer-leave")).toEqual([]);
  });
});

describe("RoomHub traffic", () => {
  it("logs and relays tears to everyone else, moving wrapped to tearing", () => {
    const { join, clock, hub } = setup();
    const opener = join(OPENER, "opener");
    const watcher = join(ALICE);
    clock.advance(1234);
    opener.send({ t: "tear", s: 3, pts: [0.123456, 0.5, 1, 0] });

    const msgs = watcher.socket.messages.slice(-2);
    expect(msgs).toEqual([
      { t: "phase", phase: "tearing", at: 1234 },
      { t: "tear", s: 3, pts: [0.1235, 0.5, 1, 0], at: 1234 },
    ]);
    expect(opener.socket.of("tear")).toEqual([]);
    expect(hub.events(ROOM)).toEqual({
      id: ROOM,
      phase: "tearing",
      events: [
        { k: "phase", at: 1234, phase: "tearing" },
        { k: "tear", at: 1234, s: 3, pts: [0.1235, 0.5, 1, 0] },
      ],
    });

    opener.send({ t: "tear", s: 3, pts: [0.2, 0.2] });
    expect(watcher.socket.of("phase")).toHaveLength(1);
  });

  it("refuses tears and phase changes from watchers", () => {
    const { join, hub } = setup();
    join(OPENER, "opener");
    const watcher = join(ALICE);
    watcher.send({ t: "tear", s: 0, pts: [0.1, 0.1] });
    watcher.send({ t: "phase", phase: "open" });
    expect(watcher.socket.of("error").map((e) => e.code)).toEqual(["not_opener", "not_opener"]);
    expect(hub.events(ROOM).events).toEqual([]);
  });

  it("relays cursors without logging them", () => {
    const { join, hub } = setup();
    const opener = join(OPENER, "opener");
    const watcher = join(ALICE);
    const id = watcher.socket.last("welcome")?.you.id;
    watcher.send({ t: "cursor", x: 0.333333, y: 0.5 });
    expect(opener.socket.last("cursor")).toEqual({ t: "cursor", id, x: 0.3333, y: 0.5 });
    expect(watcher.socket.of("cursor")).toEqual([]);
    expect(hub.events(ROOM).events).toEqual([]);
  });

  it("logs and relays reactions", () => {
    const { join, hub, clock } = setup();
    const opener = join(OPENER, "opener");
    const watcher = join(ALICE);
    const id = watcher.socket.last("welcome")?.you.id;
    clock.advance(10);
    watcher.send({ t: "react", kind: "heart", x: 0.5, y: 0.25 });
    watcher.send({ t: "react", kind: "clap" });
    expect(opener.socket.of("react")).toEqual([
      { t: "react", id, kind: "heart", x: 0.5, y: 0.25, at: 10 },
      { t: "react", id, kind: "clap", at: 10 },
    ]);
    expect(watcher.socket.of("react")).toEqual([]);
    expect(hub.events(ROOM).events).toEqual([
      { k: "react", at: 10, by: id, kind: "heart", x: 0.5, y: 0.25 },
      { k: "react", at: 10, by: id, kind: "clap" },
    ]);
  });

  it("logs and relays phase changes from the opener, ignoring no-ops", () => {
    const { join, hub } = setup();
    const opener = join(OPENER, "opener");
    const watcher = join(ALICE);
    opener.send({ t: "phase", phase: "tearing" });
    opener.send({ t: "phase", phase: "tearing" });
    opener.send({ t: "phase", phase: "open" });
    expect(watcher.socket.of("phase").map((m) => m.phase)).toEqual(["tearing", "open"]);
    expect(opener.socket.of("phase")).toEqual([]);
    expect(hub.info(ROOM).phase).toBe("open");
    expect(hub.events(ROOM).events).toHaveLength(2);
  });

  it("answers ping with pong", () => {
    const { join } = setup();
    const c = join(ALICE);
    c.send({ t: "ping" });
    expect(c.socket.messages.at(-1)).toEqual({ t: "pong" });
  });

  it("includes the log in a late joiner's welcome", () => {
    const { join } = setup();
    const opener = join(OPENER, "opener");
    opener.send({ t: "tear", s: 0, pts: [0.1, 0.1, 0.2, 0.2] });
    const late = join(ALICE);
    expect(late.socket.last("welcome")).toMatchObject({
      phase: "tearing",
      events: [{ k: "phase" }, { k: "tear", s: 0, pts: [0.1, 0.1, 0.2, 0.2] }],
    });
  });
});

describe("RoomHub validation", () => {
  it("answers invalid frames with bad_message and keeps the socket", () => {
    const { join } = setup();
    const c = join(ALICE);
    c.conn.message("not json");
    c.conn.message(JSON.stringify({ t: "tear", s: 0, pts: [0.1] }));
    c.conn.message(JSON.stringify({ t: "cursor", x: 2, y: 0 }));
    c.conn.message(new Uint8Array([1, 2, 3]));
    c.conn.message("x".repeat(LIMITS.maxMessageBytes + 1));
    expect(c.socket.of("error").map((e) => e.code)).toEqual(Array(5).fill("bad_message"));
    expect(c.socket.closed).toBeNull();
  });

  it("rejects a frame whose UTF-8 size is over the limit even if its length is not", () => {
    const { join } = setup();
    const c = join(ALICE);
    const name = "é".repeat(LIMITS.maxMessageBytes / 2);
    c.conn.message(JSON.stringify({ t: "ping", pad: name }));
    expect(c.socket.last("error")?.code).toBe("bad_message");
  });

  it("closes a socket that keeps sending garbage", () => {
    const { join } = setup();
    const opener = join(OPENER, "opener");
    const c = join(ALICE);
    for (let i = 0; i < 11; i++) c.conn.message("garbage");
    expect(c.socket.closed?.code).toBe(CLOSE_CODES.misbehaving);
    expect(opener.socket.last("peer-leave")).toBeDefined();
  });
});

describe("RoomHub rate limits", () => {
  it("drops tears over the token bucket and reports it once a second", () => {
    const { join, clock } = setup();
    const opener = join(OPENER, "opener");
    const watcher = join(ALICE);
    for (let i = 0; i < 200; i++) opener.send({ t: "tear", s: 0, pts: [0.5, 0.5] });
    expect(watcher.socket.of("tear")).toHaveLength(160);
    expect(opener.socket.of("error").map((e) => e.code)).toEqual(["rate_limited"]);

    clock.advance(1000);
    for (let i = 0; i < 100; i++) opener.send({ t: "tear", s: 0, pts: [0.5, 0.5] });
    expect(watcher.socket.of("tear")).toHaveLength(240);
    expect(opener.socket.of("error")).toHaveLength(2);
  });

  it("limits reactions to a small burst", () => {
    const { join } = setup();
    const opener = join(OPENER, "opener");
    const watcher = join(ALICE);
    for (let i = 0; i < 20; i++) watcher.send({ t: "react", kind: "wow" });
    expect(opener.socket.of("react")).toHaveLength(12);
    expect(watcher.socket.last("error")?.code).toBe("rate_limited");
  });
});

describe("RoomHub caps", () => {
  it("keeps a seat free for the opener and turns extra watchers away", () => {
    const { join } = setup({ maxPeersPerRoom: 3 });
    join(ALICE);
    join(BOB);
    const extra = join("carol-client-1");
    expect(extra.socket.last("error")?.code).toBe("room_full");
    expect(extra.socket.closed?.code).toBe(CLOSE_CODES.roomFull);
    expect(extra.socket.of("welcome")).toEqual([]);

    const opener = join(OPENER, "opener");
    expect(opener.socket.last("welcome")?.you.role).toBe("opener");
    expect(join("dave-client-1").socket.last("error")?.code).toBe("room_full");
    // A replacement reuses its own seat.
    expect(join(ALICE).socket.last("welcome")).toBeDefined();
  });

  it("stops logging at the event cap but keeps relaying", () => {
    const { join, hub } = setup({ maxEventsPerRoom: 3 });
    const opener = join(OPENER, "opener");
    const watcher = join(ALICE);
    for (let i = 0; i < 5; i++) opener.send({ t: "tear", s: i, pts: [0.1, 0.1] });
    expect(hub.events(ROOM).events).toHaveLength(3);
    expect(watcher.socket.of("tear")).toHaveLength(5);
    opener.send({ t: "phase", phase: "open" });
    expect(hub.info(ROOM).phase).toBe("open");
  });

  it("stops logging tears at the coordinate budget", () => {
    const { join, hub } = setup({ maxCoordsPerRoom: 6 });
    const opener = join(OPENER, "opener");
    opener.send({ t: "tear", s: 0, pts: [0.1, 0.1, 0.2, 0.2] });
    opener.send({ t: "tear", s: 0, pts: [0.3, 0.3] });
    opener.send({ t: "tear", s: 0, pts: [0.5, 0.5] });
    const tears = hub.events(ROOM).events.filter((e) => e.k === "tear");
    expect(tears.map((e) => (e.k === "tear" ? e.pts.length : 0))).toEqual([4, 2]);
  });
});

describe("RoomHub room lifecycle", () => {
  it("creates rooms with valid ids and reports them", () => {
    const { hub } = setup();
    const id = hub.createRoom();
    expect(id).toMatch(/^[a-hj-km-np-z2-9]{10}$/);
    expect(hub.info(id ?? "")).toEqual({ id, exists: true, phase: "wrapped", watchers: 0, hasOpener: false });
    expect(hub.info(ROOM)).toMatchObject({ exists: false, phase: "wrapped" });
    expect(hub.events(ROOM)).toEqual({ id: ROOM, phase: "wrapped", events: [] });
  });

  it("creates a room implicitly when a socket connects", () => {
    const { hub, join } = setup();
    join(ALICE);
    expect(hub.info(ROOM).exists).toBe(true);
  });

  it("evicts idle socketless rooms only when the cap is reached", () => {
    const { hub, clock, join } = setup({ maxRooms: 3 });
    const kept = join(OPENER, "opener", "O", ROOM); // stays connected
    const used = join(ALICE, "opener", "A", ROOM_B); // gets an event, then leaves
    used.send({ t: "tear", s: 0, pts: [0.1, 0.1] });
    used.conn.close();
    const empty = hub.createRoom();
    expect(hub.stats().rooms).toBe(3);

    clock.advance(20 * 60_000);
    // Empty rooms go after a short idle; rooms with history stay for a day.
    expect(hub.createRoom()).not.toBeNull();
    expect(hub.info(empty ?? "").exists).toBe(false);
    expect(hub.info(ROOM_B).exists).toBe(true);
    expect(hub.createRoom()).toBeNull();

    clock.advance(25 * 3_600_000);
    expect(hub.createRoom()).not.toBeNull();
    expect(hub.info(ROOM_B).exists).toBe(false);
    expect(hub.info(ROOM).exists).toBe(true);
    kept.conn.close();
  });

  it("refuses a socket for a new room when no room can be evicted", () => {
    const { hub, connect } = setup({ maxRooms: 1 });
    hub.createRoom();
    const c = connect(ROOM_B);
    expect(c.socket.closed?.code).toBe(CLOSE_CODES.unavailable);
    expect(hub.stats().sockets).toBe(0);
  });
});

describe("RoomHub notes", () => {
  it("logs the opener's note and relays it to everyone else", () => {
    const { join, hub, clock } = setup();
    const opener = join(OPENER, "opener");
    const giver = join(ALICE);
    const id = opener.socket.last("welcome")?.you.id;
    clock.advance(42);
    opener.send({ t: "note", text: "  Thank you!\nIt's perfect.  " });
    expect(giver.socket.last("note")).toEqual({ t: "note", id, text: "Thank you!\nIt's perfect.", at: 42 });
    expect(opener.socket.of("note")).toEqual([]);
    expect(hub.events(ROOM).events).toEqual([{ k: "note", at: 42, by: id, text: "Thank you!\nIt's perfect." }]);
  });

  it("refuses notes from watchers", () => {
    const { join, hub } = setup();
    join(OPENER, "opener");
    const giver = join(ALICE);
    giver.send({ t: "note", text: "hi" });
    expect(giver.socket.last("error")?.code).toBe("not_opener");
    expect(hub.events(ROOM).events).toEqual([]);
  });

  it("caps notes per room and rate-limits them to about one per 2 s", () => {
    const { join, hub, clock } = setup();
    const opener = join(OPENER, "opener");
    opener.send({ t: "note", text: "1" });
    opener.send({ t: "note", text: "2" });
    opener.send({ t: "note", text: "3" });
    expect(opener.socket.last("error")?.code).toBe("rate_limited");
    for (let i = 0; i < 6; i++) {
      clock.advance(2000);
      opener.send({ t: "note", text: `more ${i}` });
    }
    const notes = hub.events(ROOM).events.filter((e) => e.k === "note");
    expect(notes).toHaveLength(LIMITS.maxNotesPerRoom);
    expect(opener.socket.of("error").map((e) => e.code).at(-1)).toBe("rate_limited");
  });

  it("logs notes even when the event log is full, and replays them to a later giver", () => {
    const { join, hub } = setup({ maxEventsPerRoom: 2 });
    const opener = join(OPENER, "opener");
    opener.send({ t: "tear", s: 0, pts: [0.1, 0.1] });
    opener.send({ t: "react", kind: "heart" });
    opener.send({ t: "note", text: "Thanks" });
    expect(hub.events(ROOM).events.map((e) => e.k)).toEqual(["phase", "tear", "note"]);
    opener.conn.close();
    const giver = join(ALICE);
    expect(giver.socket.last("welcome")?.events.at(-1)).toMatchObject({ k: "note", text: "Thanks" });
  });

  it("lets the opener send reactions, which are logged", () => {
    const { join, hub } = setup();
    const opener = join(OPENER, "opener");
    opener.send({ t: "react", kind: "confetti" });
    expect(hub.events(ROOM).events).toMatchObject([{ k: "react", kind: "confetti" }]);
  });
});

describe("RoomHub persistence hints", () => {
  it("asks the store for lazy writes on tears, prompt ones otherwise, and settles when empty", () => {
    const calls: string[] = [];
    const store = new MemoryRoomStore();
    const { join } = setup({
      store: Object.assign(store, {
        put: (r: RoomRecord, urgency?: Urgency) => {
          calls.push(`put:${urgency ?? "-"}:${r.events.at(-1)?.k ?? "none"}`);
          MemoryRoomStore.prototype.put.call(store, r);
        },
        settle: (id: string) => calls.push(`settle:${id}`),
      }),
    });
    const opener = join(OPENER, "opener");
    opener.send({ t: "phase", phase: "tearing" });
    opener.send({ t: "tear", s: 0, pts: [0.5, 0.5] });
    opener.send({ t: "react", kind: "wow" });
    opener.send({ t: "note", text: "ty" });
    opener.conn.close();
    expect(calls).toEqual([
      "put:-:none",
      "put:prompt:none",
      "put:prompt:phase",
      "put:lazy:tear",
      "put:prompt:react",
      "put:prompt:note",
      `settle:${ROOM}`,
    ]);
  });
});

describe("RoomHub server events (redeemed coupons, unlocked tickets)", () => {
  it("logs them and tells everyone connected, opener and giver alike", async () => {
    const { join, hub, clock } = setup();
    const opener = join(OPENER, "opener");
    const giver = join(ALICE);
    clock.advance(500);
    expect(await hub.addServerEvent(ROOM, { k: "redeem", objectId: "coup0001", index: 2 })).toBe(true);
    expect(await hub.addServerEvent(ROOM, { k: "unlock", objectId: "tick0001" })).toBe(true);
    for (const client of [opener, giver]) {
      expect(client.socket.last("redeem")).toEqual({ t: "redeem", objectId: "coup0001", index: 2, at: 500 });
      expect(client.socket.last("unlock")).toEqual({ t: "unlock", objectId: "tick0001", at: 500 });
    }
    expect(hub.events(ROOM).events).toEqual([
      { k: "redeem", at: 500, objectId: "coup0001", index: 2 },
      { k: "unlock", at: 500, objectId: "tick0001" },
    ]);
  });

  it("creates the room when nobody has joined yet, and replays the events to a later giver", async () => {
    const { join, hub } = setup();
    expect(hub.info(ROOM_B).exists).toBe(false);
    await hub.addServerEvent(ROOM_B, { k: "unlock", objectId: "tick0001" });
    expect(hub.info(ROOM_B).exists).toBe(true);
    const giver = join(ALICE, "watcher", "Ann", ROOM_B);
    expect(giver.socket.last("welcome")?.events).toEqual([{ k: "unlock", at: 0, objectId: "tick0001" }]);
  });

  it("loads a stored room before adding to it", async () => {
    const store: RoomStore = new MemoryRoomStore();
    let hydrated = 0;
    store.hydrate = async (id) => {
      hydrated++;
      if (store.get(id)) return;
      store.put({
        id,
        createdAt: 0,
        lastActiveAt: 0,
        phase: "open",
        events: [{ k: "phase", at: 5, phase: "open" }],
        coordCount: 0,
        openerClientId: "x",
      });
    };
    const { hub } = setup({ store });
    await hub.addServerEvent(ROOM, { k: "redeem", objectId: "coup0001", index: 0 });
    expect(hydrated).toBe(1);
    expect(hub.events(ROOM).events.map((e) => e.k)).toEqual(["phase", "redeem"]);
  });

  it("logs them even when the event log is full, and asks for a prompt write", async () => {
    const urgencies: Array<Urgency | undefined> = [];
    const store: RoomStore = new MemoryRoomStore();
    const put = store.put.bind(store);
    store.put = (record, urgency) => {
      urgencies.push(urgency);
      put(record, urgency);
    };
    const { join, hub } = setup({ store, maxEventsPerRoom: 1 });
    const opener = join(OPENER, "opener");
    opener.send({ t: "tear", s: 0, pts: [0.1, 0.1] });
    await hub.addServerEvent(ROOM, { k: "redeem", objectId: "coup0001", index: 1 });
    expect(hub.events(ROOM).events.at(-1)).toMatchObject({ k: "redeem" });
    expect(urgencies.at(-1)).toBe("prompt");
  });

  it("refuses a bad room id and a full hub", async () => {
    const { hub } = setup({ maxRooms: 1 });
    expect(await hub.addServerEvent("NOT-A-ROOM", { k: "unlock", objectId: "x" })).toBe(false);
    await hub.addServerEvent(ROOM, { k: "unlock", objectId: "x" });
    expect(await hub.addServerEvent(ROOM_B, { k: "unlock", objectId: "x" })).toBe(false);
  });
});

describe("RoomHub: one browser, sender's page and recipient's page", () => {
  // Both pages of one browser send the same private clientId.
  const BROWSER = "same-browser-client-1";

  it("seats the watcher and the opener side by side, as two peers that both get the traffic", () => {
    const { join, hub, clock } = setup();
    const sender = join(BROWSER, "watcher", "Sam");
    const recipient = join(BROWSER, "opener", "Ammi");
    expect(sender.socket.closed).toBeNull();
    expect(recipient.socket.closed).toBeNull();

    const senderId = sender.socket.last("welcome")!.you.id;
    const recipientWelcome = recipient.socket.last("welcome")!;
    expect(recipientWelcome.you.role).toBe("opener");
    expect(recipientWelcome.you.id).not.toBe(senderId);
    expect(recipientWelcome.peers.map((p) => p.id)).toEqual([senderId]);
    expect(sender.socket.last("peer-join")?.peer).toEqual(recipientWelcome.you);
    expect(hub.info(ROOM)).toMatchObject({ hasOpener: true, watchers: 1 });
    expect(hub.stats().sockets).toBe(2);

    clock.advance(10);
    recipient.send({ t: "tear", s: 0, pts: [0.2, 0.2] });
    recipient.send({ t: "note", text: "Thank you!" });
    sender.send({ t: "react", kind: "heart" });
    expect(sender.socket.last("tear")).toMatchObject({ s: 0, pts: [0.2, 0.2] });
    expect(sender.socket.last("note")).toMatchObject({ id: recipientWelcome.you.id, text: "Thank you!" });
    expect(recipient.socket.last("react")).toMatchObject({ id: senderId, kind: "heart" });
    for (const raw of [...sender.socket.raw, ...recipient.socket.raw]) expect(raw).not.toContain(BROWSER);
  });

  it("works whichever page joins first", () => {
    const { join, hub } = setup();
    const recipient = join(BROWSER, "opener");
    const sender = join(BROWSER, "watcher");
    expect(recipient.socket.closed).toBeNull();
    expect(sender.socket.last("welcome")?.peers.map((p) => p.role)).toEqual(["opener"]);
    expect(hub.info(ROOM)).toMatchObject({ hasOpener: true, watchers: 1 });
  });

  it("still lets a second tab with the same role replace the first", () => {
    const { join } = setup();
    const recipient = join(BROWSER, "opener");
    const firstSender = join(BROWSER, "watcher");
    const secondSender = join(BROWSER, "watcher");
    expect(firstSender.socket.closed?.code).toBe(CLOSE_CODES.replaced);
    expect(secondSender.socket.closed).toBeNull();
    expect(recipient.socket.closed).toBeNull();
    expect(secondSender.socket.last("welcome")?.you.id).toBe(firstSender.socket.last("welcome")?.you.id);

    const secondRecipient = join(BROWSER, "opener");
    expect(recipient.socket.closed?.code).toBe(CLOSE_CODES.replaced);
    expect(secondRecipient.socket.last("welcome")?.you.role).toBe("opener");
    expect(secondSender.socket.closed).toBeNull();
  });

  it("lets the recipient's page reclaim the opener seat after a reload while the sender's page stays", () => {
    const { join, hub } = setup();
    const sender = join(BROWSER, "watcher");
    const recipient = join(BROWSER, "opener");
    recipient.conn.close();
    expect(hub.info(ROOM)).toMatchObject({ hasOpener: false, watchers: 1 });

    const stranger = join(BOB, "opener");
    expect(stranger.socket.last("welcome")?.you.role).toBe("watcher");
    const reloaded = join(BROWSER, "opener");
    expect(reloaded.socket.of("error")).toEqual([]);
    expect(reloaded.socket.last("welcome")?.you.role).toBe("opener");
    expect(sender.socket.closed).toBeNull();
  });

  it("never treats the sender's page as the opener, nor lets it block one", () => {
    const { join, hub } = setup();
    const sender = join(BROWSER, "watcher");
    expect(hub.info(ROOM).hasOpener).toBe(false);
    sender.send({ t: "tear", s: 0, pts: [0.5, 0.5] });
    expect(sender.socket.last("error")?.code).toBe("not_opener");
    // A recipient in another browser can still take the seat.
    const elsewhere = join(BOB, "opener");
    expect(elsewhere.socket.last("welcome")?.you.role).toBe("opener");
    expect(elsewhere.socket.of("error")).toEqual([]);
  });

  it("delivers a server-recorded redeem or unlock to the sender's page of the opener's browser", async () => {
    const { join, hub } = setup();
    const sender = join(BROWSER, "watcher");
    const recipient = join(BROWSER, "opener");
    await hub.addServerEvent(ROOM, { k: "redeem", objectId: "coup0001", index: 1 });
    await hub.addServerEvent(ROOM, { k: "unlock", objectId: "tick0001" });
    for (const page of [sender, recipient]) {
      expect(page.socket.last("redeem")).toMatchObject({ objectId: "coup0001", index: 1 });
      expect(page.socket.last("unlock")).toMatchObject({ objectId: "tick0001" });
    }
  });
});

describe("RoomHub deleting a room", () => {
  it("closes every socket with gone, forgets the log, and starts afresh for later sockets", async () => {
    const store = new MemoryRoomStore();
    const { join, hub } = setup({ store });
    const opener = join(OPENER, "opener");
    const giver = join(ALICE);
    opener.send({ t: "note", text: "Thank you" });
    expect(hub.events(ROOM).events).toHaveLength(1);

    await hub.deleteRoom(ROOM);
    for (const client of [opener, giver]) expect(client.socket.closed?.code).toBe(CLOSE_CODES.gone);
    expect(giver.socket.of("peer-leave")).toEqual([]);
    expect(hub.stats().sockets).toBe(0);
    expect(hub.info(ROOM).exists).toBe(false);
    expect(store.get(ROOM)).toBeUndefined();
    // The old sockets' close events arrive later and change nothing.
    opener.conn.close();
    giver.conn.close();
    expect(hub.stats().sockets).toBe(0);

    // As for an id that never existed: an empty room, and the seat is free again.
    const later = join(BOB, "opener");
    expect(later.socket.last("welcome")).toMatchObject({ events: [], phase: "wrapped", you: { role: "opener" } });
  });

  it("deletes a room that has no sockets, and one that never existed", async () => {
    const { join, hub } = setup();
    join(OPENER, "opener").conn.close();
    await hub.deleteRoom(ROOM);
    expect(hub.info(ROOM).exists).toBe(false);
    await expect(hub.deleteRoom(ROOM_B)).resolves.toBeUndefined();
  });
});

describe("the gone close code and browsers built before it", () => {
  it("is new, and today's client treats it as a dropped connection: one reconnect, into an empty room", async () => {
    const { reconnectDelay } = await import("../../src/live/backoff.ts");
    expect(Object.values(CLOSE_CODES).filter((c) => c === CLOSE_CODES.gone)).toHaveLength(1);
    expect(reconnectDelay(CLOSE_CODES.gone, 0, () => 0)).toBe(200);
    expect(reconnectDelay(CLOSE_CODES.replaced, 0)).toBeNull();
  });
});
