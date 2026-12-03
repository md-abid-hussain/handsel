/**
 * Live room client. Notes beyond `contract.ts`:
 * - You never receive your own tears, reactions, notes or phase changes back;
 *   show them locally. `state.phase` does follow your own sendTear/sendPhase.
 * - Notes go out about one per 2 s; up to 5 wait while offline and are sent
 *   after reconnecting. The server keeps at most 5 per room.
 * - `state.error` holds a code: "opener_taken", "room_full", "not_opener",
 *   "replaced" (same browser opened the room in another tab; this one stops),
 *   "gone" (the sender deleted the gift; this one stops, and the page should
 *   say so) or "invalid_room".
 * - Redeemed coupons and unlocked tickets are recorded by the server (through
 *   the gift endpoints), never sent from here. They reach everyone in the
 *   room through `onRedeem` / `onUnlock`, and appear in `onSync` like every
 *   other event.
 */
export { createRoom, createRoomConnection } from "./browser.ts";
export { getClientId } from "./client-id.ts";
export { useRoom } from "./use-room.ts";
export type { RoomError } from "./connection.ts";
export type { ConnectionStatus, RoomConnection, RoomHandlers, RoomOptions, RoomState } from "./contract.ts";
