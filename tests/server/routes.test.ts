import { describe, expect, it, vi } from "vitest";
import { API, ROOM_ID_PATTERN, type ServerMessage } from "../../shared/protocol.ts";
import { RoomHub } from "../../netlify/server/hub.ts";
import { createApp, type LiveSocket } from "../../netlify/server/routes.ts";
import { BlobsRoomStore } from "../../netlify/server/blobs-room-store.ts";
import { FakeBlobs, ROOM } from "./helpers.ts";

class FakeLiveSocket extends EventTarget implements LiveSocket {
  readyState = 1;
  sent: ServerMessage[] = [];
  closed: number | undefined;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMessage);
  }

  close(code?: number): void {
    this.closed = code;
    this.readyState = 3;
  }

  receive(data: unknown): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  disconnect(): void {
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }
}

function setup(hubOptions: ConstructorParameters<typeof RoomHub>[0] = {}) {
  const hub = new RoomHub(hubOptions);
  const sockets: FakeLiveSocket[] = [];
  const responses: Response[] = [];
  const upgrade = vi.fn((_request: Request) => {
    const socket = new FakeLiveSocket();
    const response = new Response(null, { headers: { "x-upgraded": "1" } });
    sockets.push(socket);
    responses.push(response);
    return { socket, response };
  });
  const app = createApp({ hub, upgrade, region: () => "cmh" });
  return { app, hub, upgrade, sockets, responses };
}

const wsHeaders = { headers: { upgrade: "websocket" } };

describe("REST routes", () => {
  it("reports health", async () => {
    const { app } = setup();
    const res = await app.request(API.health);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, uptimeSeconds: 0, rooms: 0, sockets: 0, region: "cmh", durable: false });
  });

  it("creates a room and describes it", async () => {
    const { app } = setup();
    const created = await app.request(API.rooms, { method: "POST" });
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const { id } = (await created.json()) as { id: string };
    expect(id).toMatch(ROOM_ID_PATTERN);

    const info = await app.request(API.room(id));
    expect(await info.json()).toEqual({ id, exists: true, phase: "wrapped", watchers: 0, hasOpener: false });
    const events = await app.request(API.roomEvents(id));
    expect(await events.json()).toEqual({ id, phase: "wrapped", events: [] });
  });

  it("describes a valid but unknown room as not existing yet", async () => {
    const { app } = setup();
    const res = await app.request(API.room(ROOM));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: ROOM, exists: false });
  });

  it("answers invalid ids and unknown paths with 404 JSON", async () => {
    const { app } = setup();
    for (const path of [API.room("NOPE"), API.roomEvents("abc"), "/api/nothing", "/api/rooms/abcdefghjk/x"]) {
      const res = await app.request(path);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
    expect((await app.request(API.rooms)).status).toBe(404);
  });

  it("returns 503 when the room cap is reached", async () => {
    const { app } = setup({ maxRooms: 1 });
    expect((await app.request(API.rooms, { method: "POST" })).status).toBe(201);
    expect((await app.request(API.rooms, { method: "POST" })).status).toBe(503);
    expect((await app.request(API.roomSocket(ROOM), wsHeaders)).status).toBe(503);
  });
});

describe("WebSocket route", () => {
  it("rejects invalid ids before upgrading", async () => {
    const { app, upgrade } = setup();
    const res = await app.request(API.roomSocket("bad"), wsHeaders);
    expect(res.status).toBe(404);
    expect(upgrade).not.toHaveBeenCalled();
  });

  it("asks for an upgrade header", async () => {
    const { app, upgrade } = setup();
    const res = await app.request(API.roomSocket(ROOM));
    expect(res.status).toBe(426);
    expect(upgrade).not.toHaveBeenCalled();
  });

  it("upgrades, creates the room implicitly and returns the upgrade response untouched", async () => {
    const { app, hub, upgrade, sockets, responses } = setup();
    const res = await app.request(API.roomSocket(ROOM), wsHeaders);
    expect(upgrade).toHaveBeenCalledOnce();
    expect(res).toBe(responses[0]);
    expect(hub.info(ROOM).exists).toBe(true);

    const socket = sockets[0];
    if (!socket) throw new Error("no socket");
    socket.receive(JSON.stringify({ t: "hello", clientId: "client-12345", role: "opener", name: "Olive" }));
    expect(socket.sent[0]).toMatchObject({ t: "welcome", you: { role: "opener", name: "Olive" } });
    expect(hub.stats().sockets).toBe(1);

    socket.disconnect();
    expect(hub.stats().sockets).toBe(0);
  });

  it("does not write to a socket that is no longer open", async () => {
    const { app, sockets } = setup();
    await app.request(API.roomSocket(ROOM), wsHeaders);
    const socket = sockets[0];
    if (!socket) throw new Error("no socket");
    socket.readyState = 2;
    socket.receive(JSON.stringify({ t: "hello", clientId: "client-12345", role: "watcher", name: "W" }));
    expect(socket.sent).toEqual([]);
  });
});

describe("durable rooms over REST", () => {
  it("serves a stored room's log from a fresh process", async () => {
    const blobs = new FakeBlobs();
    const first = new RoomHub({ store: new BlobsRoomStore({ backend: () => blobs }) });
    const socket = { send: () => {}, close: () => {} };
    const conn = first.connect(ROOM, socket);
    conn.message(JSON.stringify({ t: "hello", clientId: "opener-client-1", role: "opener", name: "Rae" }));
    conn.message(JSON.stringify({ t: "note", text: "Thank you" }));
    await first.shutdown();

    const hub = new RoomHub({ store: new BlobsRoomStore({ backend: () => blobs }) });
    const app = createApp({ hub, upgrade: () => ({ socket: new FakeLiveSocket(), response: new Response(null) }) });
    const res = await app.request(API.roomEvents(ROOM));
    expect(await res.json()).toMatchObject({ id: ROOM, events: [{ k: "note", text: "Thank you" }] });
    const info = await app.request(API.room(ROOM));
    expect(await info.json()).toMatchObject({ exists: true, hasOpener: false });
    expect((await (await app.request(API.health)).json()) as object).toMatchObject({ durable: true });
  });
});
