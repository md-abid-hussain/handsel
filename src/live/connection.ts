import {
  LIMITS,
  ROOM_ID_PATTERN,
  type ClientMessage,
  type Phase,
  type Reaction,
  type RoomEvent,
  type ServerMessage,
} from "../../shared/protocol.ts";
import { reconnectDelay } from "./backoff.ts";
import { CLOSE_CODES } from "../../netlify/server/close-codes.ts";
import type { RoomConnection, RoomHandlers, RoomOptions, RoomState } from "./contract.ts";
import type { SocketFactory, SocketLike } from "./socket.ts";
import { TearBatcher } from "./tear-batcher.ts";

export const FLUSH_MS = 33;
export const CURSOR_MS = 66;
/** No message of any kind for this long means the connection is dead. */
export const SILENCE_LIMIT_MS = LIMITS.heartbeatMs * 2.5;
export const CONNECT_TIMEOUT_MS = 10_000;
/** Notes go out at most this often; the server allows about one per 2 s. */
export const NOTE_INTERVAL_MS = 2000;
/** Notes kept while offline; the server takes no more than this per room anyway. */
export const MAX_QUEUED_NOTES = LIMITS.maxNotesPerRoom;
const TICK_MS = 5000;

/**
 * `RoomState.error` values: the server's error codes it reports, plus
 * "replaced" (this room was opened in another tab with the same browser
 * identity, so this one stopped), "gone" (the sender deleted the gift and
 * its room; this one stopped) and "invalid_room".
 */
export type RoomError = "opener_taken" | "room_full" | "not_opener" | "replaced" | "gone" | "invalid_room";

export interface LiveEnv {
  /** Full ws:// or wss:// URL of the room socket. */
  url: string;
  clientId: string;
  createSocket: SocketFactory;
  random?: () => number;
  /** Calls `wake` when the network returns or the page becomes visible; returns a cleanup. */
  watch?: (wake: () => void) => () => void;
}

const MAX_STROKE_ID = 1_000_000;

/** A coordinate the server accepts, or undefined for a missing or non-finite one. */
function coord(v: number | undefined): number | undefined {
  if (v === undefined || !Number.isFinite(v)) return undefined;
  return Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4;
}

/**
 * Maps any finite stroke id into the protocol's range, the same way every
 * time, so engines that number strokes by timestamp still work.
 */
export function wireStrokeId(id: number): number | null {
  if (!Number.isFinite(id)) return null;
  return Math.abs(Math.trunc(id)) % (MAX_STROKE_ID + 1);
}

/** Trims and cuts text to `max` UTF-16 units without splitting a surrogate pair. */
export function clip(text: string, max: number): string {
  let t = text.trim().slice(0, max);
  if (/[\uD800-\uDBFF]$/.test(t)) t = t.slice(0, -1);
  return t.trim();
}

/** A display name the server's schema accepts. */
export function cleanName(name: string): string {
  return clip(name, LIMITS.maxNameLength) || "Guest";
}

function isServerMessage(v: unknown): v is ServerMessage {
  return typeof v === "object" && v !== null && typeof (v as { t?: unknown }).t === "string";
}

class LiveRoomConnection implements RoomConnection {
  private state: RoomState = { status: "connecting", you: null, peers: [], phase: "wrapped", error: null };
  private readonly listeners = new Set<() => void>();
  private readonly handlers = new Set<Partial<RoomHandlers>>();
  private readonly tears = new TearBatcher();
  private readonly options: RoomOptions;
  private readonly env: LiveEnv;
  private readonly random: () => number;
  private readonly unwatch: () => void;

  private socket: SocketLike | null = null;
  private socketOpen = false;
  private welcomed = false;
  private closed = false;
  private attempt = 0;
  private attemptStartedAt = 0;
  private lastMessageAt = 0;
  private lastPingAt = 0;
  private lastCursorAt = Number.NEGATIVE_INFINITY;
  private pendingCursor: { x: number; y: number } | null = null;
  private pendingPhase: Phase | null = null;
  private notes: string[] = [];
  private lastNoteAt = Number.NEGATIVE_INFINITY;

  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private cursorTimer: ReturnType<typeof setTimeout> | null = null;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: RoomOptions, env: LiveEnv) {
    this.options = options;
    this.env = env;
    this.random = env.random ?? Math.random;
    if (!ROOM_ID_PATTERN.test(options.roomId)) {
      this.closed = true;
      this.state = { ...this.state, status: "closed", error: "invalid_room" };
      this.unwatch = () => {};
      return;
    }
    this.unwatch = env.watch?.(() => this.wake()) ?? (() => {});
    // Deferred so a connection closed straight away (React StrictMode) never opens a socket.
    this.retryTimer = setTimeout(() => this.open(), 0);
  }

  // ---- RoomConnection ----------------------------------------------------

  getState = (): RoomState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  listen(handlers: Partial<RoomHandlers>): () => void {
    this.handlers.add(handlers);
    return () => this.handlers.delete(handlers);
  }

  sendTear(strokeId: number, pts: number[]): void {
    const s = wireStrokeId(strokeId);
    if (s === null || this.closed || !this.mayOpen()) return;
    if (this.isLive() && this.tears.isNewStroke(s)) this.flushTears();
    const before = this.tears.size;
    this.tears.push(s, pts);
    if (this.tears.size === before) return;
    // Mirrors the server, which moves a wrapped room to tearing on the first tear.
    if (this.state.phase === "wrapped") this.setState({ phase: "tearing" });
    if (this.isLive() && this.flushTimer === null) {
      this.flushTimer = setTimeout(() => this.flushTears(), FLUSH_MS);
    }
  }

  sendCursor(x: number, y: number): void {
    const cx = coord(x);
    const cy = coord(y);
    if (!this.isLive() || cx === undefined || cy === undefined) return;
    this.pendingCursor = { x: cx, y: cy };
    if (this.cursorTimer !== null) return;
    const wait = this.lastCursorAt + CURSOR_MS - Date.now();
    if (wait <= 0) this.flushCursor();
    else this.cursorTimer = setTimeout(() => this.flushCursor(), wait);
  }

  sendReact(kind: Reaction, x?: number, y?: number): void {
    if (!this.isLive()) return;
    const msg: ClientMessage = { t: "react", kind };
    const cx = coord(x);
    const cy = coord(y);
    if (cx !== undefined) msg.x = cx;
    if (cy !== undefined) msg.y = cy;
    this.send(msg);
  }

  sendPhase(phase: Phase): void {
    if (this.closed || !this.mayOpen() || phase === this.state.phase) return;
    this.setState({ phase });
    if (this.isLive()) {
      this.flushTears();
      this.send({ t: "phase", phase });
    } else {
      this.pendingPhase = phase;
    }
  }

  sendNote(text: string): void {
    const clean = clip(text, LIMITS.maxNoteLength);
    if (!clean || this.closed || !this.mayOpen() || this.notes.length >= MAX_QUEUED_NOTES) return;
    this.notes.push(clean);
    this.pumpNotes();
  }

  close(): void {
    if (this.closed) return;
    this.flushTears();
    this.closed = true;
    this.unwatch();
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    this.welcomed = false;
    try {
      socket?.close(CLOSE_CODES.normal, "Bye");
    } catch {
      // Already closing.
    }
    this.setState({ status: "closed" });
  }

  // ---- Socket lifecycle --------------------------------------------------

  private open(): void {
    this.retryTimer = null;
    if (this.closed) return;
    this.socketOpen = false;
    this.welcomed = false;
    this.attemptStartedAt = Date.now();
    let socket: SocketLike | null = null;
    try {
      socket = this.env.createSocket(this.env.url, {
        onOpen: () => socket === this.socket && this.onOpen(),
        onMessage: (data) => socket === this.socket && this.onMessage(data),
        onClose: (code) => socket === this.socket && this.onDisconnect(code),
      });
    } catch {
      return this.onDisconnect(1006);
    }
    this.socket = socket;
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
  }

  private onOpen(): void {
    this.socketOpen = true;
    this.lastMessageAt = Date.now();
    this.lastPingAt = this.lastMessageAt;
    this.send({ t: "hello", clientId: this.env.clientId, role: this.options.role, name: cleanName(this.options.name) });
  }

  private tick(): void {
    const now = Date.now();
    if (!this.socketOpen) {
      if (now - this.attemptStartedAt > CONNECT_TIMEOUT_MS) this.drop();
      return;
    }
    if (now - this.lastMessageAt > SILENCE_LIMIT_MS) return this.drop();
    if (now - this.lastPingAt >= LIMITS.heartbeatMs) this.ping(now);
  }

  private ping(now: number): void {
    this.lastPingAt = now;
    this.send({ t: "ping" });
  }

  /** Abandons the current socket without waiting for its close event. */
  private drop(): void {
    const socket = this.socket;
    this.socket = null;
    try {
      socket?.close(CLOSE_CODES.heartbeatTimeout, "Heartbeat timeout");
    } catch {
      // Ignore: it is gone either way.
    }
    this.onDisconnect(CLOSE_CODES.heartbeatTimeout);
  }

  private onDisconnect(code: number): void {
    this.socket = null;
    this.socketOpen = false;
    this.welcomed = false;
    this.clearTimers();
    if (this.closed) return;
    const delay = reconnectDelay(code, this.attempt, this.random);
    this.attempt++;
    if (delay === null) {
      this.closed = true;
      this.unwatch();
      const error: RoomError = code === CLOSE_CODES.gone ? "gone" : "replaced";
      this.setState({ status: "closed", error });
      return;
    }
    this.setState({ status: "reconnecting" });
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  /** Network back or page visible again: retry now, or probe a quiet socket. */
  private wake(): void {
    if (this.closed) return;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.open();
    } else if (this.socketOpen) {
      this.tick();
      if (this.socket) this.ping(Date.now());
    }
  }

  private clearTimers(): void {
    for (const t of [this.retryTimer, this.flushTimer, this.cursorTimer, this.noteTimer]) if (t !== null) clearTimeout(t);
    if (this.tickTimer !== null) clearInterval(this.tickTimer);
    this.retryTimer = this.flushTimer = this.cursorTimer = this.noteTimer = this.tickTimer = null;
    this.pendingCursor = null;
  }

  // ---- Incoming ----------------------------------------------------------

  private onMessage(data: unknown): void {
    this.lastMessageAt = Date.now();
    if (typeof data !== "string") return;
    let msg: unknown;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (isServerMessage(msg)) this.handle(msg);
  }

  private handle(msg: ServerMessage): void {
    switch (msg.t) {
      case "welcome":
        return this.onWelcome(msg);
      case "peer-join": {
        if (msg.peer.id === this.state.you?.id) return;
        const peers = this.state.peers.filter((p) => p.id !== msg.peer.id);
        peers.push(msg.peer);
        return this.setState({ peers });
      }
      case "peer-leave":
        if (this.state.peers.some((p) => p.id === msg.id)) {
          this.setState({ peers: this.state.peers.filter((p) => p.id !== msg.id) });
        }
        return;
      case "tear":
        return this.emit((h) => h.onTear?.(msg.s, msg.pts));
      case "cursor":
        return this.emit((h) => h.onCursor?.(msg.id, msg.x, msg.y));
      case "react":
        return this.emit((h) => h.onReact?.(msg.id, msg.kind, msg.x, msg.y));
      case "phase":
        this.setState({ phase: msg.phase });
        return this.emit((h) => h.onPhase?.(msg.phase));
      case "note":
        return this.emit((h) => h.onNote?.(msg.id, msg.text));
      case "redeem":
        return this.emit((h) => h.onRedeem?.(msg.objectId, msg.index));
      case "unlock":
        return this.emit((h) => h.onUnlock?.(msg.objectId));
      case "error":
        // bad_message and rate_limited are transient; the message was dropped.
        if (msg.code === "opener_taken" || msg.code === "room_full" || msg.code === "not_opener") {
          this.setState({ error: msg.code });
        }
        return;
      case "pong":
        return;
    }
  }

  private onWelcome(msg: Extract<ServerMessage, { t: "welcome" }>): void {
    this.welcomed = true;
    this.attempt = 0;
    const isOpener = msg.you.role === "opener";
    if (!isOpener) {
      this.tears.clear();
      this.pendingPhase = null;
      this.notes = [];
    }
    // Points torn and notes written while offline are shown locally but not in
    // the server's log yet; include them so a rebuild from onSync keeps them.
    const pending = this.tears.peek();
    const unsent: RoomEvent[] = [
      ...pending.map(({ s, pts }): RoomEvent => ({ k: "tear", at: msg.now, s, pts })),
      ...this.notes.map((text): RoomEvent => ({ k: "note", at: msg.now, by: msg.you.id, text })),
    ];
    let phase = msg.phase;
    if (pending.length > 0 && phase === "wrapped") phase = "tearing";
    if (this.pendingPhase !== null) phase = this.pendingPhase;

    this.setState({
      status: "open",
      you: msg.you,
      peers: msg.peers,
      phase,
      error: this.options.role === "opener" && !isOpener ? ("opener_taken" satisfies RoomError) : null,
    });
    const events = unsent.length ? [...msg.events, ...unsent] : msg.events;
    this.emit((h) => h.onSync?.(events, phase));

    this.flushTears();
    if (this.pendingPhase !== null && this.pendingPhase !== msg.phase) this.send({ t: "phase", phase: this.pendingPhase });
    this.pendingPhase = null;
    this.pumpNotes();
  }

  // ---- Outgoing ----------------------------------------------------------

  private flushTears(): void {
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (!this.isLive()) return;
    for (const { s, pts } of this.tears.drain()) this.send({ t: "tear", s, pts });
  }

  /** Sends queued notes one at a time, spaced so the server never drops one. */
  private pumpNotes(): void {
    if (this.noteTimer !== null || !this.isLive() || this.notes.length === 0) return;
    const wait = this.lastNoteAt + NOTE_INTERVAL_MS - Date.now();
    if (wait > 0) {
      this.noteTimer = setTimeout(() => {
        this.noteTimer = null;
        this.pumpNotes();
      }, wait);
      return;
    }
    const text = this.notes.shift();
    if (text === undefined) return;
    this.lastNoteAt = Date.now();
    this.flushTears();
    this.send({ t: "note", text });
    this.pumpNotes();
  }

  private flushCursor(): void {
    this.cursorTimer = null;
    const cursor = this.pendingCursor;
    this.pendingCursor = null;
    if (!cursor || !this.isLive()) return;
    this.lastCursorAt = Date.now();
    this.send({ t: "cursor", x: cursor.x, y: cursor.y });
  }

  private send(msg: ClientMessage): void {
    try {
      this.socket?.send(JSON.stringify(msg));
    } catch {
      // The close event will follow and trigger a reconnect.
    }
  }

  // ---- Helpers -----------------------------------------------------------

  private isLive(): boolean {
    return this.socket !== null && this.welcomed;
  }

  /** Before the welcome, trust the requested role; the server has the final say. */
  private mayOpen(): boolean {
    const you = this.state.you;
    return you ? you.role === "opener" : this.options.role === "opener";
  }

  private setState(patch: Partial<RoomState>): void {
    const next = { ...this.state, ...patch };
    const keys = Object.keys(patch) as (keyof RoomState)[];
    if (keys.every((k) => next[k] === this.state[k])) return;
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }

  private emit(call: (handlers: Partial<RoomHandlers>) => void): void {
    for (const h of [...this.handlers]) {
      try {
        call(h);
      } catch (err) {
        console.error("[live] room handler threw", err);
      }
    }
  }
}

/** Opens a live room connection with an injected environment (sockets, URL, id). */
export function connectRoom(options: RoomOptions, env: LiveEnv): RoomConnection {
  return new LiveRoomConnection(options, env);
}
