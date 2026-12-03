/**
 * A sender's code: four plain words that bring the list of gifts sent from
 * one browser back on another phone or computer. The first time a gift is
 * saved, this browser asks the server for a code, keeps it in localStorage,
 * and from then on sends the whole local list to the server after each save.
 * Typing the code elsewhere fetches that list and merges it in.
 *
 * If the server can't be reached, every call fails quietly and the local
 * list carries on by itself.
 *
 * No React here, so any page can use it cheaply.
 */
import { GIFT_HEADERS, SENDER_API as API, type SenderGift } from "../../shared/gift";
import { readSent, writeSentList, type SentGift, type SentStorage } from "./sent";

export const SENDER_CODE_KEY = "tear-here:sender-code";

/** Sent with every call about a sender's list. */
export const SENDER_HEADER = GIFT_HEADERS.sender;

export const SENDER_API = API;

/** "amber-otter-maple-seven": four plain words joined by hyphens. */
const CODE_PATTERN = /^[a-z]{2,12}(?:-[a-z]{2,12}){3}$/;

/** Tidies a code as typed (capitals, spaces, stray punctuation) into its plain form, or null if it isn't one. */
export function readCode(typed: string): string | null {
  const words = typed
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  const code = words.join("-");
  return CODE_PATTERN.test(code) ? code : null;
}

export function getSenderCode(storage: SentStorage | null): string | null {
  try {
    const code = storage?.getItem(SENDER_CODE_KEY) ?? null;
    return code && CODE_PATTERN.test(code) ? code : null;
  } catch {
    return null;
  }
}

export function setSenderCode(storage: SentStorage | null, code: string | null): void {
  try {
    if (code) storage?.setItem(SENDER_CODE_KEY, code);
    else storage?.removeItem(SENDER_CODE_KEY);
  } catch {
    // Blocked storage: the code lasts as long as the page.
  }
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
const realFetch: FetchLike = (url, init) => fetch(url, init);

/** Only gifts with a key go to the server: the list there is for seeing and deleting them elsewhere. */
function toRemote(gifts: readonly SentGift[]): SenderGift[] {
  return gifts.flatMap((g) => (g.key ? [{ id: g.id, to: g.to, createdAt: g.at, ownerKey: g.key }] : []));
}

function fromRemote(value: unknown): SentGift | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || typeof v.to !== "string" || typeof v.createdAt !== "number") return null;
  return { id: v.id, to: v.to, at: v.createdAt, ...(typeof v.ownerKey === "string" ? { key: v.ownerKey } : {}) };
}

/** Puts two lists together: every gift once, with a key if either list has one. */
export function mergeSent(local: readonly SentGift[], remote: readonly SentGift[]): SentGift[] {
  const byId = new Map<string, SentGift>();
  for (const gift of [...local, ...remote]) {
    const was = byId.get(gift.id);
    if (!was) byId.set(gift.id, gift);
    else if (!was.key && gift.key) byId.set(gift.id, { ...was, key: gift.key });
  }
  return [...byId.values()];
}

/** Asks for a new code. Null when the server can't give one (not there yet, offline, busy). */
export async function createSenderCode(fetchFn: FetchLike = realFetch): Promise<string | null> {
  try {
    const response = await fetchFn(SENDER_API.senders, { method: "POST", headers: { accept: "application/json" } });
    if (response.status !== 201 && response.status !== 200) return null;
    const body = (await response.json()) as { code?: unknown };
    return typeof body.code === "string" ? readCode(body.code) : null;
  } catch {
    return null;
  }
}

/** Sends the whole local list under a code. True if the server took it (or there was nothing to send). */
export async function pushSentList(code: string, gifts: readonly SentGift[], fetchFn: FetchLike = realFetch): Promise<boolean> {
  if (toRemote(gifts).length === 0) return true;
  try {
    const response = await fetchFn(SENDER_API.gifts, {
      method: "PUT",
      headers: { "content-type": "application/json", [SENDER_HEADER]: code },
      body: JSON.stringify({ gifts: toRemote(gifts) }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export type FetchListResult =
  | { kind: "ok"; gifts: SentGift[] }
  /** No such code (or not a code at all). */
  | { kind: "unknown" }
  /** Too many wrong codes tried; wait a while. */
  | { kind: "busy" }
  /** The server can't be asked just now, or doesn't know about codes yet. */
  | { kind: "unavailable" };

export async function fetchSentList(code: string, fetchFn: FetchLike = realFetch): Promise<FetchListResult> {
  try {
    const response = await fetchFn(SENDER_API.gifts, { headers: { accept: "application/json", [SENDER_HEADER]: code } });
    if (response.status === 401 || response.status === 403) return { kind: "unknown" };
    if (response.status === 429) return { kind: "busy" };
    if (!response.ok) return { kind: "unavailable" };
    const body = (await response.json()) as { gifts?: unknown };
    if (!Array.isArray(body.gifts)) return { kind: "unavailable" };
    return { kind: "ok", gifts: body.gifts.map(fromRemote).filter((g): g is SentGift => g !== null) };
  } catch {
    return { kind: "unavailable" };
  }
}

/** Asks the server to forget a code and its list (the gifts themselves stay). True if it did, or had nothing to forget. */
export async function forgetSenderCodeRemote(code: string, fetchFn: FetchLike = realFetch): Promise<boolean> {
  try {
    const response = await fetchFn(SENDER_API.senders, { method: "DELETE", headers: { [SENDER_HEADER]: code } });
    return response.ok || response.status === 404 || response.status === 401;
  } catch {
    return false;
  }
}

/**
 * After a gift is saved: make sure this browser has a code, then send the
 * whole list under it. Never throws; a failure just means the list is only
 * here for now, and the next save tries again.
 */
export async function syncAfterSave(storage: SentStorage | null, fetchFn: FetchLike = realFetch): Promise<void> {
  let code = getSenderCode(storage);
  if (!code) {
    code = await createSenderCode(fetchFn);
    if (!code) return;
    setSenderCode(storage, code);
  }
  await pushSentList(code, readSent(storage), fetchFn);
}

/**
 * Brings in the list kept under a code, merges it with this browser's, and
 * (when it worked) sends the merged list back so both places hold it all.
 */
export async function pullSentList(storage: SentStorage | null, code: string, fetchFn: FetchLike = realFetch): Promise<FetchListResult> {
  const result = await fetchSentList(code, fetchFn);
  if (result.kind !== "ok") return result;
  const merged = mergeSent(readSent(storage), result.gifts);
  writeSentList(storage, merged);
  if (merged.length > result.gifts.length) await pushSentList(code, readSent(storage), fetchFn);
  return result;
}
