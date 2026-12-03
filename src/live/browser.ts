import { API, ROOM_ID_PATTERN, type CreateRoomResponse } from "../../shared/protocol.ts";
import { getClientId } from "./client-id.ts";
import { connectRoom } from "./connection.ts";
import type { RoomConnection, RoomOptions } from "./contract.ts";
import { browserSocket } from "./socket.ts";

function socketUrl(roomId: string): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}${API.roomSocket(roomId)}`;
}

/** Wakes the connection when the network returns or the tab comes back. */
function watchPage(wake: () => void): () => void {
  const onVisible = () => {
    if (document.visibilityState === "visible") wake();
  };
  window.addEventListener("online", wake);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.removeEventListener("online", wake);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export function createRoomConnection(options: RoomOptions): RoomConnection {
  return connectRoom(options, {
    url: socketUrl(options.roomId),
    clientId: getClientId(),
    createSocket: browserSocket,
    watch: watchPage,
  });
}

/** Creates a room on the server and returns its id. */
export async function createRoom(): Promise<string> {
  const res = await fetch(API.rooms, { method: "POST" });
  if (!res.ok) throw new Error(`Could not create a room (HTTP ${res.status})`);
  const body = (await res.json()) as Partial<CreateRoomResponse> | null;
  const id = body?.id;
  if (typeof id !== "string" || !ROOM_ID_PATTERN.test(id)) throw new Error("Unexpected reply when creating a room");
  return id;
}
