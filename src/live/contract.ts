/**
 * Contract for the browser side of a live room. `src/live/index.ts` must export:
 *
 *   createRoomConnection(options: RoomOptions): RoomConnection
 *   useRoom(options: RoomOptions | null): RoomState & { room: RoomConnection | null }
 *   createRoom(): Promise<string>           // POST /api/rooms, returns the id
 *   getClientId(): string                   // stable per browser
 */
import type { Peer, Phase, Reaction, Role, RoomEvent } from "../../shared/protocol";

export type ConnectionStatus = "connecting" | "open" | "reconnecting" | "closed";

export interface RoomOptions {
  roomId: string;
  role: Role;
  name: string;
}

export interface RoomState {
  status: ConnectionStatus;
  you: Peer | null;
  /** Everyone in the room except you. */
  peers: Peer[];
  phase: Phase;
  /** Set when the server refused something, e.g. the opener seat is taken. */
  error: string | null;
}

export interface RoomHandlers {
  /**
   * The full event log, sent on every (re)connect. The receiver must rebuild
   * from scratch: reset the paper, then apply these in order.
   */
  onSync(events: RoomEvent[], phase: Phase): void;
  onTear(strokeId: number, pts: number[]): void;
  onCursor(peerId: string, x: number, y: number): void;
  onReact(peerId: string, kind: Reaction, x?: number, y?: number): void;
  onPhase(phase: Phase): void;
  onNote(peerId: string, text: string): void;
  /** The server recorded a coupon being redeemed. */
  onRedeem(objectId: string, index: number): void;
  /** The server handed over a ticket's code or link. */
  onUnlock(objectId: string): void;
}

export interface RoomConnection {
  getState(): RoomState;
  /** Subscribe to state changes; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Subscribe to room traffic; returns an unsubscribe function. */
  listen(handlers: Partial<RoomHandlers>): () => void;
  /** Batched and flushed at about 30 Hz. Opener only. */
  sendTear(strokeId: number, pts: number[]): void;
  /** Throttled to about 15 Hz. */
  sendCursor(x: number, y: number): void;
  sendReact(kind: Reaction, x?: number, y?: number): void;
  /** Opener only. */
  sendPhase(phase: Phase): void;
  /** Opener only: a short note back to the giver. Kept if sent while offline. */
  sendNote(text: string): void;
  close(): void;
}
