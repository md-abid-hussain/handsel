/**
 * The sender's page and the recipient's page open in one browser: both
 * connections use the same private clientId. Real client library, real hub,
 * joined by in-memory sockets.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "../../shared/protocol.ts";
import { RoomHub } from "../../netlify/server/hub.ts";
import { connectRoom } from "../../src/live/connection.ts";
import type { RoomConnection, RoomHandlers } from "../../src/live/contract.ts";
import type { SocketFactory } from "../../src/live/socket.ts";

const ROOM = "abcdefghjk";
const BROWSER = "same-browser-client-id-1";

/** A socket factory that plugs the client straight into the hub. */
function bridge(hub: RoomHub): SocketFactory {
  return (_url, handlers) => {
    let open = true;
    const conn = hub.connect(ROOM, {
      send: (data) => {
        if (open) queueMicrotask(() => open && handlers.onMessage(data));
      },
      close: (code) => {
        if (!open) return;
        open = false;
        queueMicrotask(() => handlers.onClose(code ?? 1006));
      },
    });
    queueMicrotask(() => open && handlers.onOpen());
    return {
      send: (data) => {
        if (open) conn.message(data);
      },
      close: () => {
        if (!open) return;
        open = false;
        conn.close();
      },
    };
  };
}

function page(hub: RoomHub, role: Role, clientId = BROWSER) {
  const handlers = {
    onSync: vi.fn<RoomHandlers["onSync"]>(),
    onTear: vi.fn<RoomHandlers["onTear"]>(),
    onNote: vi.fn<RoomHandlers["onNote"]>(),
    onRedeem: vi.fn<RoomHandlers["onRedeem"]>(),
    onUnlock: vi.fn<RoomHandlers["onUnlock"]>(),
    onPhase: vi.fn<RoomHandlers["onPhase"]>(),
  };
  const room = connectRoom(
    { roomId: ROOM, role, name: role === "opener" ? "Ammi" : "Sam" },
    { url: "ws://test", clientId, createSocket: bridge(hub), random: () => 0 },
  );
  room.listen(handlers);
  return { room, handlers };
}

/** Runs timers and the microtasks the bridge queues. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(40);
}

let open: RoomConnection[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const room of open) room.close();
  open = [];
  vi.useRealTimers();
});

describe("a gift its sender deletes", () => {
  it("stops both pages of the browser for good, with error gone", async () => {
    const hub = new RoomHub();
    const sender = page(hub, "watcher");
    const recipient = page(hub, "opener");
    open.push(sender.room, recipient.room);
    await settle();
    expect(hub.stats().sockets).toBe(2);

    await hub.deleteRoom(ROOM);
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);
    for (const p of [sender, recipient]) expect(p.room.getState()).toMatchObject({ status: "closed", error: "gone" });
    // Neither came back to sit in an empty room.
    expect(hub.stats().sockets).toBe(0);
    expect(hub.info(ROOM).exists).toBe(false);
  });
});

describe("both pages of one browser in one room", () => {
  it("stay connected and see each other live", async () => {
    const hub = new RoomHub();
    const sender = page(hub, "watcher");
    const recipient = page(hub, "opener");
    open.push(sender.room, recipient.room);
    await settle();

    for (const p of [sender, recipient]) {
      expect(p.room.getState()).toMatchObject({ status: "open", error: null });
    }
    expect(recipient.room.getState().you?.role).toBe("opener");
    expect(sender.room.getState().peers.map((p) => p.role)).toEqual(["opener"]);
    expect(recipient.room.getState().peers.map((p) => p.role)).toEqual(["watcher"]);

    recipient.room.sendTear(1, [0.1, 0.2, 0.3, 0.4]);
    recipient.room.sendPhase("open");
    recipient.room.sendNote("It's perfect, thank you");
    await settle();
    expect(sender.handlers.onTear).toHaveBeenCalledWith(1, [0.1, 0.2, 0.3, 0.4]);
    expect(sender.handlers.onPhase).toHaveBeenCalledWith("open");
    expect(sender.handlers.onNote).toHaveBeenCalledWith(recipient.room.getState().you?.id, "It's perfect, thank you");
    expect(sender.room.getState().phase).toBe("open");

    await hub.addServerEvent(ROOM, { k: "redeem", objectId: "coup0001", index: 0 });
    await hub.addServerEvent(ROOM, { k: "unlock", objectId: "tick0001" });
    await settle();
    expect(sender.handlers.onRedeem).toHaveBeenCalledWith("coup0001", 0);
    expect(sender.handlers.onUnlock).toHaveBeenCalledWith("tick0001");
    expect(sender.room.getState().status).toBe("open");
  });

  it("lets the recipient's page reload and keep the opener seat, with the sender's page still live", async () => {
    const hub = new RoomHub();
    const sender = page(hub, "watcher");
    const first = page(hub, "opener");
    open.push(sender.room);
    await settle();
    first.room.close();
    await settle();

    const reloaded = page(hub, "opener");
    open.push(reloaded.room);
    await settle();
    expect(reloaded.room.getState()).toMatchObject({ status: "open", error: null });
    expect(reloaded.room.getState().you?.role).toBe("opener");
    expect(sender.room.getState().status).toBe("open");
    expect(sender.room.getState().peers.map((p) => p.role)).toEqual(["opener"]);
  });

  it("still stops an older tab with the same role, and says why", async () => {
    const hub = new RoomHub();
    const recipient = page(hub, "opener");
    const olderSender = page(hub, "watcher");
    open.push(recipient.room, olderSender.room);
    await settle();
    const newerSender = page(hub, "watcher");
    open.push(newerSender.room);
    await settle();

    expect(olderSender.room.getState()).toMatchObject({ status: "closed", error: "replaced" });
    expect(newerSender.room.getState().status).toBe("open");
    expect(recipient.room.getState().status).toBe("open");
  });
});
