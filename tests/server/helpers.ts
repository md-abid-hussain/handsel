import type { ClientMessage, Role, ServerMessage } from "../../shared/protocol.ts";
import type { BlobBackend } from "../../netlify/server/blob-backend.ts";
import { RoomHub, type HubConnection, type HubOptions, type HubSocket } from "../../netlify/server/hub.ts";

export const ROOM = "abcdefghjk";
export const ROOM_B = "bcdefghjkm";

/** In-memory stand-in for Netlify Blobs that records traffic. */
export class FakeBlobs implements BlobBackend {
  readonly data = new Map<string, string>();
  gets = 0;
  writes: string[] = [];
  deletes: string[] = [];
  inFlight = 0;
  maxInFlight = 0;
  /** When set, writes wait for this before completing. */
  gate: Promise<void> | null = null;
  failGet = false;
  failSet = false;

  async get(key: string): Promise<unknown> {
    this.gets++;
    await Promise.resolve();
    if (this.failGet) throw new Error("get failed");
    const raw = this.data.get(key);
    return raw === undefined ? null : (JSON.parse(raw) as unknown);
  }

  async set(key: string, value: unknown): Promise<void> {
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      if (this.gate) await this.gate;
      else await Promise.resolve();
      if (this.failSet) throw new Error("set failed");
      this.data.set(key, JSON.stringify(value));
      this.writes.push(key);
    } finally {
      this.inFlight--;
    }
  }

  async delete(key: string): Promise<void> {
    this.deletes.push(key);
    this.data.delete(key);
  }

  stored(key: string): Record<string, unknown> | undefined {
    const raw = this.data.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as Record<string, unknown>);
  }
}

type Of<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;

export class FakeSocket implements HubSocket {
  raw: string[] = [];
  closed: { code?: number; reason?: string } | null = null;

  send(data: string): void {
    this.raw.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closed = { code, reason };
  }

  get messages(): ServerMessage[] {
    return this.raw.map((d) => JSON.parse(d) as ServerMessage);
  }

  of<T extends ServerMessage["t"]>(t: T): Of<T>[] {
    return this.messages.filter((m): m is Of<T> => m.t === t);
  }

  last<T extends ServerMessage["t"]>(t: T): Of<T> | undefined {
    return this.of(t).at(-1);
  }

  clear(): void {
    this.raw = [];
  }
}

export interface Client {
  socket: FakeSocket;
  conn: HubConnection;
  send(msg: ClientMessage | Record<string, unknown>): void;
}

export function setup(options: HubOptions = {}) {
  let t = 1_700_000_000_000;
  const clock = {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
  const hub = new RoomHub({ now: clock.now, ...options });

  const connect = (roomId = ROOM): Client => {
    const socket = new FakeSocket();
    const conn = hub.connect(roomId, socket);
    return { socket, conn, send: (msg) => conn.message(JSON.stringify(msg)) };
  };

  const join = (clientId: string, role: Role = "watcher", name = "Ann", roomId = ROOM): Client => {
    const client = connect(roomId);
    client.send({ t: "hello", clientId, role, name });
    return client;
  };

  return { hub, clock, connect, join };
}
