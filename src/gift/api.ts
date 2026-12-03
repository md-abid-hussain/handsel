/**
 * Loading a saved gift by its id, and deleting one. The answers are a few
 * plain cases, so the screens never have to read HTTP statuses. No DOM
 * here: runs in tests.
 *
 * Every load says which browser is asking (a gift with an open limit gives
 * its places to the first few browsers), and a browser that made the gift
 * also shows its owner key, so it always gets the whole gift and never takes
 * a place.
 */
import { z } from "zod";
import { GIFT_API, GIFT_HEADERS, GIFT_LIMITS, Gift, Wrapping, type GiftState } from "../../shared/gift";
import { getClientId } from "../live/client-id";
import { ownerKeyFor } from "../make/sent";

export type GiftLoad =
  | { kind: "gift"; id: string; gift: Gift; createdAt: number; state: GiftState }
  /** Time-locked: only what the wrapped parcel needs. */
  | { kind: "locked"; id: string; openAt: string; to: string; from: string; wrapping: Wrapping }
  /** It has an open limit and as many browsers as it allows have it already; this one is not among them. */
  | { kind: "limitReached"; id: string; openLimit: number; to: string; from: string; wrapping: Wrapping }
  | { kind: "missing" }
  /** The network or the server let us down; worth trying again. */
  | { kind: "failed" };

export const EMPTY_STATE: GiftState = { redeemed: {}, unlocked: [] };

const StateShape = z.object({
  redeemed: z.record(z.string(), z.array(z.number().int().min(0))),
  unlocked: z.array(z.string()),
});

const LockedShape = z.object({
  id: z.string(),
  locked: z.literal(true),
  openAt: z.string(),
  to: z.string(),
  from: z.string(),
  wrapping: Wrapping,
});

const LimitShape = z.object({
  id: z.string(),
  limitReached: z.literal(true),
  openLimit: z.number().int().min(1).max(GIFT_LIMITS.openLimitMax),
  to: z.string(),
  from: z.string(),
  wrapping: Wrapping,
});

const LoadedShape = z.object({
  id: z.string(),
  gift: Gift,
  createdAt: z.number(),
  state: StateShape.optional(),
});

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Reads a load response body into a GiftLoad. Exported for tests. */
export function readGiftLoad(status: number, body: unknown): GiftLoad {
  if (status === 404) return { kind: "missing" };
  if (status < 200 || status >= 300) return { kind: "failed" };
  const locked = LockedShape.safeParse(body);
  if (locked.success) {
    const { id, openAt, to, from, wrapping } = locked.data;
    return { kind: "locked", id, openAt, to, from, wrapping };
  }
  const limited = LimitShape.safeParse(body);
  if (limited.success) {
    const { id, openLimit, to, from, wrapping } = limited.data;
    return { kind: "limitReached", id, openLimit, to, from, wrapping };
  }
  const loaded = LoadedShape.safeParse(body);
  if (!loaded.success) return { kind: "failed" };
  const { id, gift, createdAt, state } = loaded.data;
  return { kind: "gift", id, gift, createdAt, state: state ?? EMPTY_STATE };
}

export interface Asker {
  /** This browser's id; by default the one the live room uses. Null sends none. */
  clientId?: string | null;
  /** The key this browser was given when it made the gift; by default looked up. Null sends none. */
  ownerKey?: string | null;
}

function safely<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

/** The headers that say who is asking for a gift. */
export function askerHeaders(id: string, asker: Asker = {}): Record<string, string> {
  const clientId = asker.clientId === undefined ? safely(getClientId, null) : asker.clientId;
  const ownerKey = asker.ownerKey === undefined ? safely(() => ownerKeyFor(id), null) : asker.ownerKey;
  const headers: Record<string, string> = {};
  if (clientId) headers[GIFT_HEADERS.clientId] = clientId;
  if (ownerKey) headers[GIFT_HEADERS.authorization] = `Bearer ${ownerKey}`;
  return headers;
}

/** Whether this browser made the gift (holds its key), so it may delete it. */
export function canDelete(id: string): boolean {
  return Boolean(safely(() => ownerKeyFor(id), null));
}

export async function loadGift(
  id: string,
  options: { fetch?: FetchLike; signal?: AbortSignal } & Asker = {},
): Promise<GiftLoad> {
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  try {
    const response = await doFetch(GIFT_API.gift(id), {
      headers: { accept: "application/json", ...askerHeaders(id, options) },
      signal: options.signal,
    });
    if (response.status === 404) return { kind: "missing" };
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      return { kind: "failed" };
    }
    return readGiftLoad(response.status, body);
  } catch {
    return { kind: "failed" };
  }
}

export type DeleteOutcome = "deleted" | "wrong_key" | "too_many_tries" | "failed";

/**
 * Deletes a gift this browser made: the gift, its photos and voice note, and
 * everything that came back. Deleting one that is already gone counts as done.
 */
export async function deleteGift(id: string, options: { fetch?: FetchLike; ownerKey?: string | null } = {}): Promise<DeleteOutcome> {
  const ownerKey = options.ownerKey === undefined ? safely(() => ownerKeyFor(id), null) : options.ownerKey;
  if (!ownerKey) return "wrong_key";
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  try {
    const response = await doFetch(GIFT_API.gift(id), {
      method: "DELETE",
      headers: { [GIFT_HEADERS.authorization]: `Bearer ${ownerKey}` },
    });
    if (response.status === 204 || response.status === 200 || response.status === 404) return "deleted";
    if (response.status === 429) return "too_many_tries";
    if (response.status === 401 || response.status === 403) return "wrong_key";
    return "failed";
  } catch {
    return "failed";
  }
}
