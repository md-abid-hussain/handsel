/**
 * Wire protocol shared by the browser and the Netlify Server process.
 * This file is the contract: change it only together with both sides.
 *
 * Coordinates are always normalised to the parcel's paper area:
 * x and y in [0, 1], origin top-left. Never send pixels.
 */
import { z } from "zod";

export const ROLES = ["opener", "watcher"] as const;
export type Role = (typeof ROLES)[number];

/** wrapped: nothing torn yet. tearing: paper partly torn. open: paper gone, box open. */
export const PHASES = ["wrapped", "tearing", "open"] as const;
export type Phase = (typeof PHASES)[number];

export const REACTIONS = ["confetti", "heart", "clap", "wow"] as const;
export type Reaction = (typeof REACTIONS)[number];

export const LIMITS = {
  maxPeersPerRoom: 60,
  /** Flat coordinate count per tear message (x,y pairs), so 256 points. */
  maxCoordsPerTear: 512,
  maxMessageBytes: 8192,
  maxNameLength: 24,
  maxEventsPerRoom: 20_000,
  /** A thank-you note from the recipient back to the giver. */
  maxNoteLength: 280,
  maxNotesPerRoom: 5,
  roomIdLength: 10,
  /** Client heartbeat; must stay under the server's 30 s socket idle timeout. */
  heartbeatMs: 20_000,
} as const;

/** Room ids: lowercase letters and digits without lookalikes. */
export const ROOM_ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const ROOM_ID_PATTERN = /^[a-hj-km-np-z2-9]{10}$/;

export interface Peer {
  /** Public id derived by the server; never the private clientId. */
  id: string;
  name: string;
  role: Role;
  /** 0-359, assigned by the server, used for cursor and avatar colour. */
  hue: number;
}

/** Events the server keeps per room, in order, for late joiners and replay. */
export type RoomEvent =
  | { k: "tear"; at: number; s: number; pts: number[] }
  | { k: "react"; at: number; by: string; kind: Reaction; x?: number; y?: number }
  | { k: "note"; at: number; by: string; text: string }
  /** Recorded by the server when the recipient redeems a coupon or gets a ticket's code. */
  | { k: "redeem"; at: number; objectId: string; index: number }
  | { k: "unlock"; at: number; objectId: string }
  | { k: "phase"; at: number; phase: Phase };

const coord = z.number().min(0).max(1);

export const ClientMessage = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("hello"),
    /** Random, private, stable per browser; lets a reconnect reclaim its seat. */
    clientId: z.string().min(8).max(64),
    role: z.enum(ROLES),
    name: z.string().trim().min(1).max(LIMITS.maxNameLength),
  }),
  z.object({
    t: z.literal("tear"),
    /** Stroke id: increments each time the finger goes down. */
    s: z.number().int().min(0).max(1_000_000),
    /** Points appended to stroke s: flat [x0, y0, x1, y1, ...]. */
    pts: z
      .array(coord)
      .min(2)
      .max(LIMITS.maxCoordsPerTear)
      .refine((a) => a.length % 2 === 0, "pts must hold x,y pairs"),
  }),
  z.object({ t: z.literal("cursor"), x: coord, y: coord }),
  z.object({
    t: z.literal("react"),
    kind: z.enum(REACTIONS),
    x: coord.optional(),
    y: coord.optional(),
  }),
  z.object({ t: z.literal("phase"), phase: z.enum(PHASES) }),
  /** Opener only: a short note back to whoever sent the gift. */
  z.object({ t: z.literal("note"), text: z.string().trim().min(1).max(LIMITS.maxNoteLength) }),
  z.object({ t: z.literal("ping") }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export type ErrorCode =
  | "bad_message"
  | "room_full"
  | "opener_taken"
  | "not_opener"
  | "rate_limited";

export type ServerMessage =
  | {
      t: "welcome";
      you: Peer;
      peers: Peer[];
      phase: Phase;
      /** Full ordered log so far; replaces any state the client already has. */
      events: RoomEvent[];
      /** Milliseconds since the room was created, on the server clock. */
      now: number;
    }
  | { t: "peer-join"; peer: Peer }
  | { t: "peer-leave"; id: string }
  | { t: "tear"; s: number; pts: number[]; at: number }
  | { t: "cursor"; id: string; x: number; y: number }
  | { t: "react"; id: string; kind: Reaction; x?: number; y?: number; at: number }
  | { t: "phase"; phase: Phase; at: number }
  | { t: "note"; id: string; text: string; at: number }
  | { t: "redeem"; objectId: string; index: number; at: number }
  | { t: "unlock"; objectId: string; at: number }
  | { t: "error"; code: ErrorCode; message: string }
  | { t: "pong" };

/** REST shapes. */
export interface CreateRoomResponse {
  id: string;
}
export interface RoomInfoResponse {
  id: string;
  exists: boolean;
  phase: Phase;
  watchers: number;
  hasOpener: boolean;
}
export interface RoomEventsResponse {
  id: string;
  phase: Phase;
  events: RoomEvent[];
}

export const API = {
  rooms: "/api/rooms",
  room: (id: string) => `/api/rooms/${id}`,
  roomEvents: (id: string) => `/api/rooms/${id}/events`,
  roomSocket: (id: string) => `/api/rooms/${id}/ws`,
  health: "/api/health",
} as const;
