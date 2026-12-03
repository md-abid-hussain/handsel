import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createRoomConnection } from "./browser.ts";
import type { RoomConnection, RoomOptions, RoomState } from "./contract.ts";

const CLOSED: RoomState = { status: "closed", you: null, peers: [], phase: "wrapped", error: null };
const CONNECTING: RoomState = { ...CLOSED, status: "connecting" };
const subscribeNothing = () => () => {};

/**
 * Keeps a live connection open for as long as `options` (compared by value)
 * stay the same; pass null to stay disconnected.
 */
export function useRoom(options: RoomOptions | null): RoomState & { room: RoomConnection | null } {
  const roomId = options?.roomId ?? null;
  const role = options?.role ?? null;
  const name = options?.name ?? null;
  const [room, setRoom] = useState<RoomConnection | null>(null);

  useEffect(() => {
    if (roomId === null || role === null || name === null) {
      setRoom(null);
      return;
    }
    const conn = createRoomConnection({ roomId, role, name });
    setRoom(conn);
    return () => conn.close();
  }, [roomId, role, name]);

  const fallback = roomId === null ? CLOSED : CONNECTING;
  const subscribe = useCallback((listener: () => void) => room?.subscribe(listener) ?? subscribeNothing(), [room]);
  const getSnapshot = useCallback(() => room?.getState() ?? fallback, [room, fallback]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  return useMemo(() => ({ ...state, room }), [state, room]);
}
