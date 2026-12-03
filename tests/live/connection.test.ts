import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS, type ClientMessage, type Peer, type Role, type ServerMessage } from "../../shared/protocol.ts";
import { CLOSE_CODES } from "../../netlify/server/close-codes.ts";
import {
  cleanName,
  connectRoom,
  CURSOR_MS,
  FLUSH_MS,
  MAX_QUEUED_NOTES,
  NOTE_INTERVAL_MS,
  SILENCE_LIMIT_MS,
  wireStrokeId,
} from "../../src/live/connection.ts";
import type { RoomHandlers, RoomOptions } from "../../src/live/contract.ts";
import type { SocketHandlers, SocketLike } from "../../src/live/socket.ts";

const ROOM = "abcdefghjk";
const CLIENT = "client-id-0123456789";

class FakeSocket implements SocketLike {
  sent: ClientMessage[] = [];
  closed: { code?: number; reason?: string } | null = null;

  private readonly handlers: SocketHandlers;

  constructor(handlers: SocketHandlers) {
    this.handlers = handlers;
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ClientMessage);
  }

  close(code?: number, reason?: string): void {
    this.closed = { code, reason };
  }

  open(): void {
    this.handlers.onOpen();
  }

  receive(msg: ServerMessage): void {
    this.handlers.onMessage(JSON.stringify(msg));
  }

  serverClose(code: number): void {
    this.handlers.onClose(code);
  }

  of<T extends ClientMessage["t"]>(t: T): Extract<ClientMessage, { t: T }>[] {
    return this.sent.filter((m): m is Extract<ClientMessage, { t: T }> => m.t === t);
  }
}

const peer = (id: string, role: Role = "watcher"): Peer => ({ id, name: id, role, hue: 10 });

function welcome(role: Role = "opener", extra: Partial<Extract<ServerMessage, { t: "welcome" }>> = {}): ServerMessage {
  return { t: "welcome", you: peer("me", role), peers: [], phase: "wrapped", events: [], now: 100, ...extra };
}

function setup(options: Partial<RoomOptions> = {}) {
  const sockets: FakeSocket[] = [];
  let wake: () => void = () => {};
  const room = connectRoom(
    { roomId: ROOM, role: "opener", name: "Olive", ...options },
    {
      url: "ws://test/api/rooms/abcdefghjk/ws",
      clientId: CLIENT,
      random: () => 0,
      createSocket: (_url, handlers) => {
        const s = new FakeSocket(handlers);
        sockets.push(s);
        return s;
      },
      watch: (fn) => {
        wake = fn;
        return () => {};
      },
    },
  );
  const handlers = {
    onSync: vi.fn<RoomHandlers["onSync"]>(),
    onTear: vi.fn<RoomHandlers["onTear"]>(),
    onCursor: vi.fn<RoomHandlers["onCursor"]>(),
    onReact: vi.fn<RoomHandlers["onReact"]>(),
    onPhase: vi.fn<RoomHandlers["onPhase"]>(),
    onNote: vi.fn<RoomHandlers["onNote"]>(),
  };
  room.listen(handlers);
  const current = () => {
    const s = sockets.at(-1);
    if (!s) throw new Error("no socket yet");
    return s;
  };
  /** Runs the deferred connect, opens the socket and delivers a welcome. */
  const connect = (msg: ServerMessage = welcome(options.role ?? "opener")) => {
    vi.advanceTimersByTime(0);
    current().open();
    current().receive(msg);
    return current();
  };
  return { room, sockets, handlers, current, connect, wake: () => wake() };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("connecting", () => {
  it("opens no socket when closed straight away (React StrictMode)", () => {
    const { room, sockets } = setup();
    room.close();
    vi.advanceTimersByTime(10_000);
    expect(sockets).toHaveLength(0);
    expect(room.getState().status).toBe("closed");
  });

  it("says hello, then becomes open on welcome and syncs", () => {
    const { room, current, handlers } = setup({ name: "  Olive  " });
    expect(room.getState().status).toBe("connecting");
    vi.advanceTimersByTime(0);
    current().open();
    expect(current().sent).toEqual([{ t: "hello", clientId: CLIENT, role: "opener", name: "Olive" }]);
    expect(room.getState().status).toBe("connecting");

    const events = [{ k: "phase" as const, at: 5, phase: "tearing" as const }];
    current().receive(welcome("opener", { phase: "tearing", events, peers: [peer("w1")] }));
    expect(room.getState()).toMatchObject({ status: "open", you: { id: "me" }, phase: "tearing", error: null });
    expect(room.getState().peers).toEqual([peer("w1")]);
    expect(handlers.onSync).toHaveBeenCalledWith(events, "tearing");
  });

  it("keeps getState referentially stable until something changes", () => {
    const { room, connect, current } = setup();
    const listener = vi.fn();
    room.subscribe(listener);
    const before = room.getState();
    expect(room.getState()).toBe(before);
    connect();
    const after = room.getState();
    expect(after).not.toBe(before);
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    current().receive({ t: "pong" });
    current().receive({ t: "phase", phase: "wrapped", at: 1 });
    expect(room.getState()).toBe(after);
    expect(listener).not.toHaveBeenCalled();
  });

  it("refuses an invalid room id without opening a socket", () => {
    const { room, sockets } = setup({ roomId: "nope" });
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(0);
    expect(room.getState()).toMatchObject({ status: "closed", error: "invalid_room" });
  });

  it("cleans names to what the server accepts", () => {
    expect(cleanName("   ")).toBe("Guest");
    expect(cleanName("x".repeat(40))).toHaveLength(LIMITS.maxNameLength);
    // A cut through an emoji's surrogate pair drops the lone half.
    expect(cleanName(`${"a".repeat(23)}😀`)).toBe("a".repeat(23));
  });
});

describe("room traffic", () => {
  it("tracks peers and phase and forwards traffic to listeners", () => {
    const { room, current, connect, handlers } = setup({ role: "watcher" });
    connect();
    current().receive({ t: "peer-join", peer: peer("w2") });
    current().receive({ t: "peer-join", peer: { ...peer("w2"), name: "Renamed" } });
    expect(room.getState().peers).toEqual([{ ...peer("w2"), name: "Renamed" }]);
    current().receive({ t: "peer-leave", id: "w2" });
    expect(room.getState().peers).toEqual([]);

    current().receive({ t: "tear", s: 2, pts: [0.1, 0.2], at: 50 });
    current().receive({ t: "cursor", id: "o", x: 0.3, y: 0.4 });
    current().receive({ t: "react", id: "w3", kind: "heart", at: 60 });
    current().receive({ t: "phase", phase: "open", at: 70 });
    expect(handlers.onTear).toHaveBeenCalledWith(2, [0.1, 0.2]);
    expect(handlers.onCursor).toHaveBeenCalledWith("o", 0.3, 0.4);
    expect(handlers.onReact).toHaveBeenCalledWith("w3", "heart", undefined, undefined);
    expect(handlers.onPhase).toHaveBeenCalledWith("open");
    expect(room.getState().phase).toBe("open");
  });

  it("keeps delivering when one listener throws", () => {
    const { room, current, connect } = setup({ role: "watcher" });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const good = vi.fn();
    room.listen({
      onTear: () => {
        throw new Error("boom");
      },
    });
    room.listen({ onTear: good });
    connect();
    current().receive({ t: "tear", s: 0, pts: [0.1, 0.1], at: 1 });
    expect(good).toHaveBeenCalled();
    error.mockRestore();
  });

  it("reports a taken opener seat", () => {
    const { room, current } = setup({ role: "opener" });
    vi.advanceTimersByTime(0);
    current().open();
    current().receive({ t: "error", code: "opener_taken", message: "taken" });
    current().receive(welcome("watcher"));
    expect(room.getState()).toMatchObject({ error: "opener_taken", you: { role: "watcher" } });
    room.sendTear(0, [0.5, 0.5]);
    vi.advanceTimersByTime(FLUSH_MS);
    expect(current().of("tear")).toEqual([]);
  });
});

describe("tear batching", () => {
  it("batches points and flushes about every 33 ms", () => {
    const { room, connect } = setup();
    const socket = connect();
    room.sendTear(1, [0.1, 0.1]);
    room.sendTear(1, [0.2, 0.2]);
    expect(socket.of("tear")).toEqual([]);
    expect(room.getState().phase).toBe("tearing");
    vi.advanceTimersByTime(FLUSH_MS);
    expect(socket.of("tear")).toEqual([{ t: "tear", s: 1, pts: [0.1, 0.1, 0.2, 0.2] }]);
  });

  it("flushes the previous stroke before a new stroke's points", () => {
    const { room, connect } = setup();
    const socket = connect();
    room.sendTear(1, [0.1, 0.1]);
    room.sendTear(2, [0.2, 0.2]);
    expect(socket.of("tear")).toEqual([{ t: "tear", s: 1, pts: [0.1, 0.1] }]);
    vi.advanceTimersByTime(FLUSH_MS);
    expect(socket.of("tear").map((m) => m.s)).toEqual([1, 2]);
  });

  it("splits large batches to the protocol limit", () => {
    const { room, connect } = setup();
    const socket = connect();
    room.sendTear(1, Array.from({ length: 1200 }, () => 0.5));
    vi.advanceTimersByTime(FLUSH_MS);
    expect(socket.of("tear").map((m) => m.pts.length)).toEqual([512, 512, 176]);
  });

  it("keeps points torn while disconnected and sends them after the welcome", () => {
    const { room, connect, current, sockets, handlers } = setup();
    connect();
    current().serverClose(1006);
    expect(room.getState().status).toBe("reconnecting");

    room.sendTear(4, [0.3, 0.3]);
    room.sendTear(4, [0.4, 0.4]);
    room.sendPhase("open");
    vi.advanceTimersByTime(200); // backoff with random() = 0
    expect(sockets).toHaveLength(2);
    current().open();
    current().receive(welcome("opener", { phase: "tearing", events: [], now: 900 }));

    expect(handlers.onSync).toHaveBeenLastCalledWith([{ k: "tear", at: 900, s: 4, pts: [0.3, 0.3, 0.4, 0.4] }], "open");
    expect(current().sent.slice(1)).toEqual([
      { t: "tear", s: 4, pts: [0.3, 0.3, 0.4, 0.4] },
      { t: "phase", phase: "open" },
    ]);
    expect(room.getState().phase).toBe("open");
  });

  it("maps out-of-range stroke ids into the protocol range, consistently", () => {
    const { room, connect } = setup();
    const socket = connect();
    const stamp = 1_733_212_345_678;
    room.sendTear(stamp, [0.1, 0.1]);
    room.sendTear(stamp, [0.2, 0.2]);
    room.sendTear(Number.NaN, [0.3, 0.3]);
    vi.advanceTimersByTime(FLUSH_MS);
    expect(socket.of("tear")).toEqual([{ t: "tear", s: wireStrokeId(stamp), pts: [0.1, 0.1, 0.2, 0.2] }]);
    expect(wireStrokeId(42)).toBe(42);
    expect(wireStrokeId(-7.9)).toBe(7);
    expect(wireStrokeId(stamp)).toBeLessThanOrEqual(1_000_000);
  });

  it("flushes pending points on close", () => {
    const { room, connect } = setup();
    const socket = connect();
    room.sendTear(1, [0.1, 0.1]);
    room.close();
    expect(socket.of("tear")).toHaveLength(1);
    expect(socket.closed?.code).toBe(CLOSE_CODES.normal);
    expect(room.getState().status).toBe("closed");
  });
});

describe("cursor and reactions", () => {
  it("throttles cursors to about 15 Hz and sends the latest position", () => {
    const { room, connect } = setup({ role: "watcher" });
    const socket = connect();
    room.sendCursor(0.1, 0.1);
    room.sendCursor(0.2, 0.2);
    room.sendCursor(0.3, 0.3);
    expect(socket.of("cursor")).toEqual([{ t: "cursor", x: 0.1, y: 0.1 }]);
    vi.advanceTimersByTime(CURSOR_MS);
    expect(socket.of("cursor")).toEqual([
      { t: "cursor", x: 0.1, y: 0.1 },
      { t: "cursor", x: 0.3, y: 0.3 },
    ]);
  });

  it("drops cursors and reactions while disconnected", () => {
    const { room, connect, current } = setup({ role: "watcher" });
    connect();
    current().serverClose(1006);
    room.sendCursor(0.5, 0.5);
    room.sendReact("heart");
    expect(current().sent.filter((m) => m.t !== "hello")).toEqual([]);
  });

  it("sends reactions with optional positions", () => {
    const { room, connect } = setup({ role: "watcher" });
    const socket = connect();
    room.sendReact("confetti", 0.123456, 2);
    room.sendReact("wow");
    room.sendReact("clap", Number.NaN, 0.5);
    expect(socket.of("react")).toEqual([
      { t: "react", kind: "confetti", x: 0.1235, y: 1 },
      { t: "react", kind: "wow" },
      { t: "react", kind: "clap", y: 0.5 },
    ]);
  });

  it("ignores cursors with non-finite coordinates", () => {
    const { room, connect } = setup({ role: "watcher" });
    const socket = connect();
    room.sendCursor(Number.NaN, 0.5);
    room.sendCursor(0.5, Number.POSITIVE_INFINITY);
    expect(socket.of("cursor")).toEqual([]);
  });
});

describe("reconnecting", () => {
  it("reconnects at once after a server restart", () => {
    const { connect, current, sockets, room } = setup();
    connect();
    current().serverClose(CLOSE_CODES.restarting);
    expect(room.getState().status).toBe("reconnecting");
    vi.advanceTimersByTime(0);
    expect(sockets).toHaveLength(2);
  });

  it("backs off between failed attempts", () => {
    const { connect, current, sockets } = setup();
    connect();
    current().serverClose(1006);
    vi.advanceTimersByTime(199);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
    current().serverClose(1006); // never opened
    vi.advanceTimersByTime(399);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
  });

  it("stops when replaced by another tab", () => {
    const { connect, current, sockets, room } = setup();
    connect();
    current().serverClose(CLOSE_CODES.replaced);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(room.getState()).toMatchObject({ status: "closed", error: "replaced" });
  });

  it("stops when the sender deleted the gift, and says so with error \"gone\"", () => {
    const { connect, current, sockets, room } = setup({ role: "watcher" });
    connect();
    current().serverClose(CLOSE_CODES.gone);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(room.getState()).toMatchObject({ status: "closed", error: "gone" });
  });

  it("stops on gone even while it was reconnecting", () => {
    const { connect, current, sockets, room } = setup();
    connect();
    current().serverClose(1006);
    expect(room.getState().status).toBe("reconnecting");
    vi.advanceTimersByTime(1000);
    current().open();
    current().serverClose(CLOSE_CODES.gone);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
    expect(room.getState()).toMatchObject({ status: "closed", error: "gone" });
  });

  it("pings on the heartbeat and drops a silent connection", () => {
    const { connect, sockets, room } = setup();
    const socket = connect();
    vi.advanceTimersByTime(LIMITS.heartbeatMs);
    expect(socket.of("ping")).toHaveLength(1);
    vi.advanceTimersByTime(SILENCE_LIMIT_MS - LIMITS.heartbeatMs);
    expect(socket.closed).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(socket.closed?.code).toBe(CLOSE_CODES.heartbeatTimeout);
    expect(room.getState().status).toBe("reconnecting");
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(200);
    expect(sockets).toHaveLength(2);
  });

  it("stays connected while messages keep arriving", () => {
    const { connect } = setup();
    const socket = connect();
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(LIMITS.heartbeatMs);
      socket.receive({ t: "pong" });
    }
    expect(socket.closed).toBeNull();
  });

  it("retries immediately when the page wakes up", () => {
    const { connect, current, sockets, wake } = setup();
    connect();
    current().serverClose(1006);
    expect(sockets).toHaveLength(1);
    wake();
    expect(sockets).toHaveLength(2);
  });

  it("gives up on a socket that never opens", () => {
    const { sockets, room } = setup();
    vi.advanceTimersByTime(0);
    vi.advanceTimersByTime(15_000);
    expect(sockets[0]?.closed?.code).toBe(CLOSE_CODES.heartbeatTimeout);
    expect(room.getState().status).toBe("reconnecting");
  });

  it("does not reconnect after close()", () => {
    const { connect, room, sockets } = setup();
    connect();
    room.close();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });
});

describe("notes", () => {
  it("sends a cleaned note right away when connected and fires onNote for incoming ones", () => {
    const { room, connect, handlers } = setup();
    const socket = connect();
    room.sendNote(`  ${"x".repeat(LIMITS.maxNoteLength + 20)}  `);
    room.sendNote("   ");
    expect(socket.of("note")).toEqual([{ t: "note", text: "x".repeat(LIMITS.maxNoteLength) }]);
    socket.receive({ t: "note", id: "p1", text: "Hello", at: 5 });
    expect(handlers.onNote).toHaveBeenCalledWith("p1", "Hello");
  });

  it("spaces several notes about 2 s apart so the server keeps them all", () => {
    const { room, connect } = setup();
    const socket = connect();
    room.sendNote("one");
    room.sendNote("two");
    room.sendNote("three");
    expect(socket.of("note").map((n) => n.text)).toEqual(["one"]);
    vi.advanceTimersByTime(NOTE_INTERVAL_MS);
    expect(socket.of("note").map((n) => n.text)).toEqual(["one", "two"]);
    vi.advanceTimersByTime(NOTE_INTERVAL_MS);
    expect(socket.of("note").map((n) => n.text)).toEqual(["one", "two", "three"]);
  });

  it("queues notes while disconnected, includes them in onSync and sends them after reconnecting", () => {
    const { room, connect, current, handlers } = setup();
    connect();
    current().serverClose(1006);
    for (let i = 0; i < MAX_QUEUED_NOTES + 2; i++) room.sendNote(`note ${i}`);
    expect(current().of("note")).toEqual([]);

    vi.advanceTimersByTime(200);
    current().open();
    current().receive(welcome("opener", { phase: "open", now: 700 }));
    const synced = handlers.onSync.mock.lastCall?.[0] ?? [];
    expect(synced.filter((e) => e.k === "note")).toHaveLength(MAX_QUEUED_NOTES);
    expect(synced[0]).toEqual({ k: "note", at: 700, by: "me", text: "note 0" });

    vi.advanceTimersByTime(NOTE_INTERVAL_MS * MAX_QUEUED_NOTES);
    expect(current().of("note").map((n) => n.text)).toEqual(
      Array.from({ length: MAX_QUEUED_NOTES }, (_, i) => `note ${i}`),
    );
  });

  it("drops queued notes when the welcome says you are not the opener", () => {
    const { room, current } = setup({ role: "opener" });
    room.sendNote("early");
    vi.advanceTimersByTime(0);
    current().open();
    current().receive(welcome("watcher"));
    vi.advanceTimersByTime(NOTE_INTERVAL_MS * 3);
    expect(current().of("note")).toEqual([]);
  });

  it("ignores notes from watchers", () => {
    const { room, connect } = setup({ role: "watcher" });
    const socket = connect();
    room.sendNote("hi");
    expect(socket.of("note")).toEqual([]);
  });
});

describe("server events (redeemed coupons, unlocked tickets)", () => {
  it("delivers live redeem and unlock messages to onRedeem and onUnlock", () => {
    const { room, current, connect } = setup({ role: "watcher" });
    const onRedeem = vi.fn<RoomHandlers["onRedeem"]>();
    const onUnlock = vi.fn<RoomHandlers["onUnlock"]>();
    room.listen({ onRedeem, onUnlock });
    connect();
    current().receive({ t: "redeem", objectId: "coup0001", index: 2, at: 90 });
    current().receive({ t: "unlock", objectId: "tick0001", at: 95 });
    expect(onRedeem).toHaveBeenCalledWith("coup0001", 2);
    expect(onUnlock).toHaveBeenCalledWith("tick0001");
  });

  it("includes them in onSync like every other event", () => {
    const { connect, handlers } = setup({ role: "watcher" });
    const events = [
      { k: "phase", at: 1, phase: "open" },
      { k: "redeem", at: 2, objectId: "coup0001", index: 0 },
      { k: "unlock", at: 3, objectId: "tick0001" },
    ] as const;
    connect(welcome("watcher", { events: [...events], phase: "open" }));
    expect(handlers.onSync).toHaveBeenCalledWith(events, "open");
  });

  it("reaches the opener too, and ignores listeners without the handler", () => {
    const { room, current, connect } = setup({ role: "opener" });
    const onUnlock = vi.fn<RoomHandlers["onUnlock"]>();
    room.listen({ onTear: vi.fn() });
    room.listen({ onUnlock });
    connect();
    current().receive({ t: "unlock", objectId: "tick0002", at: 10 });
    expect(onUnlock).toHaveBeenCalledWith("tick0002");
  });
});
