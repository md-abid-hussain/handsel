/**
 * The two calls a recipient makes on a saved gift: unlocking a ticket and
 * redeeming a coupon. Every outcome, including no network at all, comes back
 * as a value, never a throw. Pure apart from the fetch it is handed.
 */
import { GIFT_API, type GiftState, type UnlockRefusal, type UnlockResponse } from "../../../../shared/gift";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** The browser's fetch, looked up when called, never at import. */
export const browserFetch: FetchLike = (input, init) => fetch(input, init);

/** Could not reach the server at all, or it answered with something unexpected. Both are worth a retry. */
export type Failure = "offline" | "server";

export type UnlockResult =
  | { ok: true; code: string; url: string }
  | { ok: false; reason: "wrong_answer"; triesLeft: number }
  | { ok: false; reason: "too_many_tries"; retryAfterSeconds: number | null }
  | { ok: false; reason: "locked" | "not_found" | "needs_answer" | Failure };

export type RedeemResult = { ok: true; state: GiftState } | { ok: false; reason: "locked" | "not_found" | Failure };

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function postJson(fetchFn: FetchLike, url: string, body: unknown): Promise<Response> {
  return fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function retryAfter(header: string | null): number | null {
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

export async function requestUnlock(
  fetchFn: FetchLike,
  giftId: string,
  objectId: string,
  answer?: string,
): Promise<UnlockResult> {
  let res: Response;
  try {
    res = await postJson(fetchFn, GIFT_API.unlock(giftId), answer === undefined ? { objectId } : { objectId, answer });
  } catch {
    return { ok: false, reason: "offline" };
  }
  const body = await readJson(res);
  if (res.ok) {
    const b = (body ?? {}) as Partial<UnlockResponse>;
    if (typeof b.code === "string" && typeof b.url === "string") return { ok: true, code: b.code, url: b.url };
    return { ok: false, reason: "server" };
  }
  const refusal = (body ?? {}) as Partial<UnlockRefusal>;
  switch (res.status) {
    case 403:
      return {
        ok: false,
        reason: "wrong_answer",
        triesLeft: typeof refusal.triesLeft === "number" ? Math.max(0, Math.floor(refusal.triesLeft)) : 0,
      };
    case 429:
      return { ok: false, reason: "too_many_tries", retryAfterSeconds: retryAfter(res.headers.get("retry-after")) };
    case 423:
      return { ok: false, reason: "locked" };
    case 404:
      return { ok: false, reason: "not_found" };
    case 400:
      return { ok: false, reason: "needs_answer" };
    default:
      return { ok: false, reason: "server" };
  }
}

function isGiftState(value: unknown): value is GiftState {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<GiftState>;
  return (
    !!v.redeemed &&
    typeof v.redeemed === "object" &&
    Object.values(v.redeemed).every((list) => Array.isArray(list) && list.every((n) => Number.isInteger(n))) &&
    Array.isArray(v.unlocked)
  );
}

export async function requestRedeem(
  fetchFn: FetchLike,
  giftId: string,
  objectId: string,
  index: number,
): Promise<RedeemResult> {
  let res: Response;
  try {
    res = await postJson(fetchFn, GIFT_API.redeem(giftId), { objectId, index });
  } catch {
    return { ok: false, reason: "offline" };
  }
  const body = await readJson(res);
  if (res.ok) return isGiftState(body) ? { ok: true, state: body } : { ok: false, reason: "server" };
  if (res.status === 423) return { ok: false, reason: "locked" };
  if (res.status === 404) return { ok: false, reason: "not_found" };
  return { ok: false, reason: "server" };
}
