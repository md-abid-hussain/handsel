/**
 * Loading a saved gift by its id. The answer is one of four plain cases, so
 * the screens never have to read HTTP statuses. No DOM here: runs in tests.
 */
import { z } from "zod";
import { GIFT_API, Gift, Wrapping, type GiftState } from "../../shared/gift";

export type GiftLoad =
  | { kind: "gift"; id: string; gift: Gift; createdAt: number; state: GiftState }
  /** Time-locked: only what the wrapped parcel needs. */
  | { kind: "locked"; id: string; openAt: string; to: string; from: string; wrapping: Wrapping }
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
  const loaded = LoadedShape.safeParse(body);
  if (!loaded.success) return { kind: "failed" };
  const { id, gift, createdAt, state } = loaded.data;
  return { kind: "gift", id, gift, createdAt, state: state ?? EMPTY_STATE };
}

export async function loadGift(id: string, options: { fetch?: FetchLike; signal?: AbortSignal } = {}): Promise<GiftLoad> {
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  try {
    const response = await doFetch(GIFT_API.gift(id), { headers: { accept: "application/json" }, signal: options.signal });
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
