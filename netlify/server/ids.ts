import { createHash } from "node:crypto";
import { LIMITS, ROOM_ID_ALPHABET, ROOM_ID_PATTERN } from "../../shared/protocol.ts";
import { hashString } from "../../shared/rng.ts";

export type RandomBytes = (length: number) => Uint8Array;

const cryptoBytes: RandomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));

export function isRoomId(id: string): boolean {
  return ROOM_ID_PATTERN.test(id);
}

/** Crypto-random room id, unbiased over ROOM_ID_ALPHABET. */
export function newRoomId(randomBytes: RandomBytes = cryptoBytes): string {
  const n = ROOM_ID_ALPHABET.length;
  // Bytes at or above this would favour the first letters; skip them.
  const limit = 256 - (256 % n);
  let id = "";
  while (id.length < LIMITS.roomIdLength) {
    for (const b of randomBytes(LIMITS.roomIdLength * 2)) {
      if (b >= limit) continue;
      id += ROOM_ID_ALPHABET[b % n];
      if (id.length === LIMITS.roomIdLength) break;
    }
  }
  return id;
}

/**
 * Public peer id. Salted with the room id so one browser cannot be followed
 * across rooms, and one-way so the private clientId never leaks.
 */
export function peerIdFor(roomId: string, clientId: string): string {
  return createHash("sha256").update(`${roomId}\n${clientId}`).digest("base64url").slice(0, 12);
}

export function hueFor(peerId: string): number {
  return hashString(peerId) % 360;
}
