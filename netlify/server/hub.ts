import {
  LIMITS,
  ROOM_ID_PATTERN,
  type ClientMessage,
  type ErrorCode,
  type Peer,
  type Phase,
  type Role,
  type RoomEvent,
  type RoomEventsResponse,
  type RoomInfoResponse,
  type ServerMessage,
} from "../../shared/protocol.ts";
import { CLOSE_CODES } from "./close-codes.ts";
import { cleanName, cleanNote, parseFrame, round4 } from "./frames.ts";
import { hueFor, newRoomId, peerIdFor } from "./ids.ts";
import { DEFAULT_RATE_LIMITS, makeBuckets, type BucketName, type RateLimits, type TokenBucket } from "./rate-limit.ts";
import { MemoryRoomStore, newRoomRecord, type RoomRecord, type RoomStore, type Urgency } from "./room-store.ts";

/** The only things the hub needs from a socket. */
export interface HubSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

/** Events the server adds to a room on its own; the hub stamps the time. */
export type ServerRoomEvent = { k: "redeem"; objectId: string; index: number } | { k: "unlock"; objectId: string };

/** Feed socket traffic into the hub through this. */
export interface HubConnection {
  message(data: unknown): void;
  close(): void;
}

export interface HubOptions {
  store?: RoomStore;
  /** Epoch milliseconds. */
  now?: () => number;
  newRoomId?: () => string;
  maxRooms?: number;
  maxPeersPerRoom?: number;
  maxEventsPerRoom?: number;
  /** Tear coordinates kept per room; bounds memory for a single room. */
  maxCoordsPerRoom?: number;
  maxNotesPerRoom?: number;
  /** Rooms without sockets that have been idle this long may be evicted. */
  roomIdleMs?: number;
  /** Same, for rooms with no events and no opener: they can be recreated losslessly. */
  emptyRoomIdleMs?: number;
  rateLimits?: RateLimits;
}

export interface HubStats {
  rooms: number;
  liveRooms: number;
  sockets: number;
  /** Whether rooms survive this process. */
  durable: boolean;
}

const HOUR = 3_600_000;
const RATE_ERROR_INTERVAL_MS = 1000;

interface Member {
  /** Private: the browser's clientId and the role it asked for (see seatKey). */
  key: string;
  peer: Peer;
  conn: Conn;
}

/**
 * A browser holds one seat per role it asks for. The sender's page (watcher)
 * and the recipient's page (opener) open in one browser are two peers that
 * never replace each other; a second tab asking for the same role replaces
 * the first. Keyed by the requested role, which a client never changes, not
 * the granted one (an opener request may be seated as a watcher).
 */
function seatKey(clientId: string, requested: Role): string {
  return `${requested}:${clientId}`;
}

interface LiveRoom {
  record: RoomRecord;
  /** Every attached socket, including ones that have not sent hello yet. */
  conns: Set<Conn>;
  /** Joined peers by seat key (private clientId and requested role). */
  members: Map<string, Member>;
}

interface Conn {
  room: LiveRoom;
  socket: HubSocket;
  member: Member | null;
  closed: boolean;
  buckets: Record<BucketName, TokenBucket>;
  lastRateErrorAt: number;
}

type Msg<T extends ClientMessage["t"]> = Extract<ClientMessage, { t: T }>;

export class RoomHub {
  private readonly store: RoomStore;
  private readonly now: () => number;
  private readonly makeId: () => string;
  private readonly maxRooms: number;
  private readonly maxPeers: number;
  private readonly maxEvents: number;
  private readonly maxCoords: number;
  private readonly maxNotes: number;
  private readonly roomIdleMs: number;
  private readonly emptyRoomIdleMs: number;
  private readonly rateLimits: RateLimits;
  private readonly live = new Map<string, LiveRoom>();
  private socketCount = 0;
  private stopping = false;

  constructor(options: HubOptions = {}) {
    this.store = options.store ?? new MemoryRoomStore();
    this.now = options.now ?? Date.now;
    this.makeId = options.newRoomId ?? (() => newRoomId());
    this.maxRooms = options.maxRooms ?? 2000;
    this.maxPeers = options.maxPeersPerRoom ?? LIMITS.maxPeersPerRoom;
    this.maxEvents = options.maxEventsPerRoom ?? LIMITS.maxEventsPerRoom;
    this.maxCoords = options.maxCoordsPerRoom ?? 300_000;
    this.maxNotes = options.maxNotesPerRoom ?? LIMITS.maxNotesPerRoom;
    this.roomIdleMs = options.roomIdleMs ?? 24 * HOUR;
    this.emptyRoomIdleMs = options.emptyRoomIdleMs ?? HOUR / 4;
    this.rateLimits = options.rateLimits ?? DEFAULT_RATE_LIMITS;
  }

  // ---- Rooms -------------------------------------------------------------

  /** Loads a room from the store if it is not in memory yet. */
  async prepare(id: string): Promise<void> {
    if (this.store.get(id)) return;
    await this.store.hydrate(id);
    if (this.store.size() > this.maxRooms) this.evictIdle(this.now());
  }

  /**
   * Deletes a room for good: closes every socket in it with `gone` (clients
   * must not reconnect) and removes its log from memory and storage. A
   * socket that connects afterwards finds an empty room, as for an id that
   * never existed.
   */
  async deleteRoom(id: string): Promise<void> {
    const room = this.live.get(id);
    if (room) {
      this.live.delete(id);
      for (const conn of [...room.conns]) {
        conn.closed = true;
        this.socketCount--;
        safeClose(conn.socket, CLOSE_CODES.gone, "This gift was deleted");
      }
      room.conns.clear();
      room.members.clear();
    }
    await this.store.remove(id);
  }

  /** Stops taking messages and writes every pending change. Call before closing sockets. */
  async shutdown(): Promise<void> {
    this.stopping = true;
    await this.store.flush();
  }

  /** Creates a room with a fresh id; null when the room cap is reached. */
  createRoom(): string | null {
    let id = this.makeId();
    while (this.store.get(id)) id = this.makeId();
    return this.ensureRoom(id) ? id : null;
  }

  /** Returns the room, creating it if needed; null when the room cap is reached. */
  ensureRoom(id: string): RoomRecord | null {
    const existing = this.store.get(id);
    if (existing) return existing;
    const now = this.now();
    if (this.store.size() >= this.maxRooms) {
      this.evictIdle(now);
      if (this.store.size() >= this.maxRooms) return null;
    }
    const record = newRoomRecord(id, now);
    this.store.put(record);
    return record;
  }

  info(id: string): RoomInfoResponse {
    const record = this.store.get(id);
    let watchers = 0;
    let hasOpener = false;
    for (const m of this.live.get(id)?.members.values() ?? []) {
      if (m.peer.role === "opener") hasOpener = true;
      else watchers++;
    }
    return { id, exists: record !== undefined, phase: record?.phase ?? "wrapped", watchers, hasOpener };
  }

  events(id: string): RoomEventsResponse {
    const record = this.store.get(id);
    return { id, phase: record?.phase ?? "wrapped", events: record?.events ?? [] };
  }

  /**
   * Logs something the server itself did for this room's gift (a coupon
   * redeemed, a ticket's code handed over) and tells everyone connected.
   * Creates the room if it does not exist yet; false when it cannot (bad id,
   * room cap reached). Like notes, these few events ignore the event cap.
   */
  async addServerEvent(roomId: string, event: ServerRoomEvent): Promise<boolean> {
    if (!ROOM_ID_PATTERN.test(roomId)) return false;
    await this.prepare(roomId);
    const room = this.live.get(roomId);
    const record = room?.record ?? this.ensureRoom(roomId);
    if (!record) return false;
    const now = this.now();
    const at = this.at(record, now);
    const logged: RoomEvent =
      event.k === "redeem" ? { k: "redeem", at, objectId: event.objectId, index: event.index } : { k: "unlock", at, objectId: event.objectId };
    record.events.push(logged);
    this.logged(record, now, "prompt");
    if (room) {
      const msg: ServerMessage =
        logged.k === "redeem"
          ? { t: "redeem", objectId: logged.objectId, index: logged.index, at }
          : { t: "unlock", objectId: event.objectId, at };
      this.broadcast(room, msg);
    }
    return true;
  }

  stats(): HubStats {
    return {
      rooms: this.store.size(),
      liveRooms: this.live.size,
      sockets: this.socketCount,
      durable: this.store.isDurable(),
    };
  }

  /** Drops idle rooms from memory; a durable store keeps its copy. */
  private evictIdle(now: number): void {
    for (const record of [...this.store.values()]) {
      if (this.live.has(record.id)) continue;
      const idle = now - record.lastActiveAt;
      const empty = record.events.length === 0 && record.openerClientId === null;
      if (idle > this.roomIdleMs || (empty && idle > this.emptyRoomIdleMs)) {
        this.store.evict(record.id);
      }
    }
  }

  // ---- Sockets -----------------------------------------------------------

  /** Attaches a socket to a room, creating the room if it does not exist. */
  connect(roomId: string, socket: HubSocket): HubConnection {
    const record = this.ensureRoom(roomId);
    if (!record) {
      socket.close(CLOSE_CODES.unavailable, "Too many rooms");
      return { message: () => {}, close: () => {} };
    }
    let room = this.live.get(roomId);
    if (!room) {
      room = { record, conns: new Set(), members: new Map() };
      this.live.set(roomId, room);
    }
    const conn: Conn = {
      room,
      socket,
      member: null,
      closed: false,
      buckets: makeBuckets(this.rateLimits, this.now()),
      lastRateErrorAt: Number.NEGATIVE_INFINITY,
    };
    room.conns.add(conn);
    this.socketCount++;
    return {
      message: (data) => this.onFrame(conn, data),
      close: () => this.detach(conn),
    };
  }

  private onFrame(conn: Conn, data: unknown): void {
    if (conn.closed || this.stopping) return;
    const now = this.now();
    if (!conn.buckets.frame.take(now)) return this.rateLimited(conn, now);
    const msg = parseFrame(data);
    if (!msg) return this.reject(conn, now, "Invalid message");

    const member = conn.member;
    if (!member) {
      if (msg.t !== "hello") return this.reject(conn, now, "Send hello first");
      if (!conn.buckets.misc.take(now)) return this.rateLimited(conn, now);
      return this.join(conn, msg, now);
    }

    switch (msg.t) {
      case "hello":
        return this.reject(conn, now, "Already joined");
      case "tear":
        if (!conn.buckets.tear.take(now)) return this.rateLimited(conn, now);
        return this.tear(member, msg, now);
      case "cursor":
        if (!conn.buckets.cursor.take(now)) return this.rateLimited(conn, now);
        return this.broadcast(
          conn.room,
          { t: "cursor", id: member.peer.id, x: round4(msg.x), y: round4(msg.y) },
          conn,
        );
      case "react":
        if (!conn.buckets.react.take(now)) return this.rateLimited(conn, now);
        return this.react(member, msg, now);
      case "note":
        if (!conn.buckets.note.take(now)) return this.rateLimited(conn, now);
        return this.note(member, msg, now);
      case "phase":
        if (!conn.buckets.misc.take(now)) return this.rateLimited(conn, now);
        if (member.peer.role !== "opener") return this.sendError(conn, "not_opener", "Only the opener can change the phase");
        if (msg.phase !== conn.room.record.phase) this.setPhase(conn.room, msg.phase, now, conn);
        return;
      case "ping":
        if (!conn.buckets.misc.take(now)) return this.rateLimited(conn, now);
        return this.send(conn, { t: "pong" });
    }
  }

  private join(conn: Conn, hello: Msg<"hello">, now: number): void {
    const { room } = conn;
    const { record } = room;
    const key = seatKey(hello.clientId, hello.role);
    const previous = room.members.get(key);
    // The opener seat belongs to a browser: the same clientId reclaims it after a reload.
    const seatFree = record.openerClientId === null || record.openerClientId === hello.clientId;
    const role: Role = hello.role === "opener" && seatFree ? "opener" : "watcher";

    // A replacement reuses the seat it replaces, so it never counts against the cap.
    if (!previous && !this.hasSeat(room, role)) {
      this.sendError(conn, "room_full", "This room is full");
      return this.kick(conn, CLOSE_CODES.roomFull, "Room is full");
    }
    if (hello.role === "opener" && !seatFree) {
      this.sendError(conn, "opener_taken", "Someone else is opening this gift; you joined as a watcher");
    }
    const claimsSeat = role === "opener" && record.openerClientId === null;
    if (claimsSeat) record.openerClientId = hello.clientId;

    // One-way and salted with the room id, so it reveals neither the clientId nor
    // that the two pages of one browser belong together.
    const id = peerIdFor(record.id, key);
    const peer: Peer = { id, name: cleanName(hello.name), role, hue: hueFor(id) };
    if (previous) this.retire(previous.conn, CLOSE_CODES.replaced, "Replaced by a newer connection");

    const member: Member = { key, peer, conn };
    conn.member = member;
    room.members.set(key, member);
    record.lastActiveAt = now;
    if (claimsSeat) this.store.put(record, "prompt");

    const peers = [...room.members.values()].filter((m) => m !== member).map((m) => m.peer);
    this.send(conn, {
      t: "welcome",
      you: peer,
      peers,
      phase: record.phase,
      events: record.events,
      now: this.at(record, now),
    });
    if (!previous || !samePeer(previous.peer, peer)) this.broadcast(room, { t: "peer-join", peer }, conn);
  }

  /** Watchers leave one seat free for the opener while the opener is away. */
  private hasSeat(room: LiveRoom, role: Role): boolean {
    const count = room.members.size;
    if (role === "opener") return count < this.maxPeers;
    const openerHere = [...room.members.values()].some((m) => m.peer.role === "opener");
    return count < (openerHere ? this.maxPeers : this.maxPeers - 1);
  }

  private tear(member: Member, msg: Msg<"tear">, now: number): void {
    const { conn } = member;
    if (member.peer.role !== "opener") return this.sendError(conn, "not_opener", "Only the opener can tear");
    const { room } = conn;
    const { record } = room;
    if (record.phase === "wrapped") this.setPhase(room, "tearing", now, conn);
    const at = this.at(record, now);
    const pts = msg.pts.map(round4);
    if (this.canLog(record, pts.length)) {
      record.events.push({ k: "tear", at, s: msg.s, pts });
      record.coordCount += pts.length;
      this.logged(record, now, "lazy");
    }
    this.broadcast(room, { t: "tear", s: msg.s, pts, at }, conn);
  }

  private react(member: Member, msg: Msg<"react">, now: number): void {
    const { room } = member.conn;
    const { record } = room;
    const at = this.at(record, now);
    const x = msg.x === undefined ? undefined : round4(msg.x);
    const y = msg.y === undefined ? undefined : round4(msg.y);
    const point = { ...(x === undefined ? {} : { x }), ...(y === undefined ? {} : { y }) };
    if (this.canLog(record, 0)) {
      record.events.push({ k: "react", at, by: member.peer.id, kind: msg.kind, ...point });
      this.logged(record, now, "prompt");
    }
    this.broadcast(room, { t: "react", id: member.peer.id, kind: msg.kind, ...point, at }, member.conn);
  }

  private note(member: Member, msg: Msg<"note">, now: number): void {
    const { conn } = member;
    if (member.peer.role !== "opener") return this.sendError(conn, "not_opener", "Only the recipient can send a note");
    const text = cleanNote(msg.text);
    if (!text) return this.reject(conn, now, "Empty note");
    const { room } = conn;
    const { record } = room;
    const notes = record.events.reduce((n, e) => (e.k === "note" ? n + 1 : n), 0);
    if (notes >= this.maxNotes) return this.sendError(conn, "rate_limited", "No more notes in this room");
    const at = this.at(record, now);
    // Notes are few and matter most to the giver, so the event cap does not apply.
    record.events.push({ k: "note", at, by: member.peer.id, text });
    this.logged(record, now, "prompt");
    this.broadcast(room, { t: "note", id: member.peer.id, text, at }, conn);
  }

  private setPhase(room: LiveRoom, phase: Phase, now: number, except: Conn): void {
    const { record } = room;
    const at = this.at(record, now);
    record.phase = phase;
    if (this.canLog(record, 0)) record.events.push({ k: "phase", at, phase });
    this.logged(record, now, "prompt");
    this.broadcast(room, { t: "phase", phase, at }, except);
  }

  private canLog(record: RoomRecord, coords: number): boolean {
    return record.events.length < this.maxEvents && record.coordCount + coords <= this.maxCoords;
  }

  private logged(record: RoomRecord, now: number, urgency: Urgency): void {
    record.lastActiveAt = now;
    this.store.put(record, urgency);
  }

  private at(record: RoomRecord, now: number): number {
    return Math.max(0, now - record.createdAt);
  }

  // ---- Leaving -----------------------------------------------------------

  private detach(conn: Conn): void {
    if (conn.closed) return;
    conn.closed = true;
    const { room } = conn;
    room.conns.delete(conn);
    this.socketCount--;
    const member = conn.member;
    if (member && room.members.get(member.key) === member) {
      room.members.delete(member.key);
      room.record.lastActiveAt = this.now();
      this.broadcast(room, { t: "peer-leave", id: member.peer.id });
    }
    if (room.conns.size === 0) {
      this.live.delete(room.record.id);
      this.store.settle(room.record.id);
    }
  }

  /** Drops a replaced socket without telling the room anyone left. */
  private retire(conn: Conn, code: number, reason: string): void {
    conn.closed = true;
    conn.room.conns.delete(conn);
    this.socketCount--;
    safeClose(conn.socket, code, reason);
  }

  private kick(conn: Conn, code: number, reason: string): void {
    this.detach(conn);
    safeClose(conn.socket, code, reason);
  }

  // ---- Sending -----------------------------------------------------------

  private send(conn: Conn, msg: ServerMessage): void {
    safeSend(conn.socket, JSON.stringify(msg));
  }

  private broadcast(room: LiveRoom, msg: ServerMessage, except?: Conn): void {
    const data = JSON.stringify(msg);
    for (const m of room.members.values()) {
      if (m.conn !== except) safeSend(m.conn.socket, data);
    }
  }

  private sendError(conn: Conn, code: ErrorCode, message: string): void {
    this.send(conn, { t: "error", code, message });
  }

  private reject(conn: Conn, now: number, message: string): void {
    this.sendError(conn, "bad_message", message);
    if (!conn.buckets.bad.take(now)) this.kick(conn, CLOSE_CODES.misbehaving, "Too many invalid messages");
  }

  /** Drops the message; tells the client at most once a second. */
  private rateLimited(conn: Conn, now: number): void {
    if (now - conn.lastRateErrorAt < RATE_ERROR_INTERVAL_MS) return;
    conn.lastRateErrorAt = now;
    this.sendError(conn, "rate_limited", "Slow down");
  }
}

function samePeer(a: Peer, b: Peer): boolean {
  return a.id === b.id && a.name === b.name && a.role === b.role && a.hue === b.hue;
}

// A socket may already be closing when we write to it; its close event follows.
function safeSend(socket: HubSocket, data: string): void {
  try {
    socket.send(data);
  } catch {
    /* ignore */
  }
}

function safeClose(socket: HubSocket, code: number, reason: string): void {
  try {
    socket.close(code, reason);
  } catch {
    /* ignore */
  }
}
