import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { API, type CreateRoomResponse } from "../../shared/protocol.ts";
import type { RoomHub } from "./hub.ts";
import { isRoomId } from "./ids.ts";

/** The parts of the platform's server-side WebSocket the routes use. */
export interface LiveSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "message" | "close", listener: (event: Event) => void): void;
}

export type UpgradeFn = (request: Request) => { socket: LiveSocket; response: Response };

export interface AppDeps {
  hub: RoomHub;
  upgrade: UpgradeFn;
  /** Region the instance runs in, when known. */
  region?: () => string | null;
  now?: () => number;
}

const OPEN = 1;
// Set per response rather than in middleware: Hono rebuilds a response when
// middleware edits it, which would lose the platform's WebSocket upgrade marker.
const NO_STORE = { "Cache-Control": "no-store" };

function roomIdParam(c: Context): string {
  return c.req.param("id") ?? "";
}

function json(c: Context, body: unknown, status: ContentfulStatusCode = 200): Response {
  return c.json(body, status, NO_STORE);
}

export function createApp(deps: AppDeps): Hono {
  const { hub, upgrade } = deps;
  const now = deps.now ?? Date.now;
  const region = deps.region ?? (() => null);
  const startedAt = now();
  const app = new Hono();

  app.get(API.health, (c) => {
    const { rooms, sockets, durable } = hub.stats();
    const uptimeSeconds = Math.floor((now() - startedAt) / 1000);
    return json(c, { ok: true, uptimeSeconds, rooms, sockets, region: region(), durable });
  });

  app.post(API.rooms, (c) => {
    const id = hub.createRoom();
    if (!id) return json(c, { error: "too_many_rooms" }, 503);
    const body: CreateRoomResponse = { id };
    return json(c, body, 201);
  });

  app.get(API.room(":id"), async (c) => {
    const id = roomIdParam(c);
    if (!isRoomId(id)) return c.notFound();
    await hub.prepare(id);
    return json(c, hub.info(id));
  });

  app.get(API.roomEvents(":id"), async (c) => {
    const id = roomIdParam(c);
    if (!isRoomId(id)) return c.notFound();
    await hub.prepare(id);
    return json(c, hub.events(id));
  });

  app.get(API.roomSocket(":id"), async (c) => {
    const id = roomIdParam(c);
    if (!isRoomId(id)) return c.notFound();
    if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
      return json(c, { error: "expected_websocket" }, 426);
    }
    await hub.prepare(id);
    if (!hub.ensureRoom(id)) return json(c, { error: "too_many_rooms" }, 503);

    const { socket, response } = upgrade(c.req.raw);
    const conn = hub.connect(id, {
      send: (data) => {
        if (socket.readyState === OPEN) socket.send(data);
      },
      close: (code, reason) => socket.close(code, reason),
    });
    socket.addEventListener("message", (e) => conn.message(e instanceof MessageEvent ? e.data : undefined));
    socket.addEventListener("close", () => conn.close());
    return response;
  });

  app.notFound((c) => json(c, { error: "not_found" }, 404));
  app.onError((err, c) => {
    console.error("[api]", err);
    return json(c, { error: "internal" }, 500);
  });

  return app;
}
