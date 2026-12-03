/**
 * The gifts this browser has wrapped, so a sender who loses the address of a
 * gift's page can find it again, and can delete a gift for good. There are
 * no accounts: the list lives in localStorage on this device and holds only
 * the gift's id, who it was for, when it was made, and the sender's key for
 * it (the server's proof that this browser made it). The list itself is
 * never sent anywhere; a key is sent only to that gift's own address.
 *
 * No React and nothing from the make screens, so any page can use it
 * cheaply (the React hook is in useSent.ts).
 */
import { ROOM_ID_PATTERN } from "../../shared/protocol";

export const SENT_KEY = "tear-here:sent";

/** More than anyone will make by hand; the oldest fall off the end. */
export const SENT_MAX = 60;

export interface SentGift {
  id: string;
  /** Who it was for, as written on the tag. */
  to: string;
  /** When it was wrapped, epoch milliseconds. */
  at: number;
  /** The sender's key for this gift (SaveGiftResponse.ownerKey). Missing for gifts made before keys existed. */
  key?: string;
}

/** A key as the server issues them: base64url, of a sane length. */
const KEY_PATTERN = /^[A-Za-z0-9_-]{20,200}$/;

/** The part of the Storage interface used here, so tests can pass a fake. */
export type SentStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function isEntry(value: unknown): value is SentGift {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    ROOM_ID_PATTERN.test(v.id) &&
    typeof v.to === "string" &&
    typeof v.at === "number" &&
    Number.isFinite(v.at)
  );
}

/** Reads the list, newest first. Anything unreadable is left out rather than breaking the page. */
export function parseSent(raw: string | null): SentGift[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const list: SentGift[] = [];
  for (const item of parsed) {
    if (!isEntry(item) || seen.has(item.id)) continue;
    seen.add(item.id);
    const key = (item as { key?: unknown }).key;
    list.push({ id: item.id, to: item.to.slice(0, 60), at: item.at, ...(typeof key === "string" && KEY_PATTERN.test(key) ? { key } : {}) });
  }
  return list.sort((a, b) => b.at - a.at).slice(0, SENT_MAX);
}

export function readSent(storage: SentStorage | null): SentGift[] {
  if (!storage) return [];
  try {
    return parseSent(storage.getItem(SENT_KEY));
  } catch {
    return [];
  }
}

function write(storage: SentStorage | null, list: SentGift[]): void {
  if (!storage) return;
  try {
    if (list.length === 0) storage.removeItem(SENT_KEY);
    else storage.setItem(SENT_KEY, JSON.stringify(list));
  } catch {
    // Full or blocked storage: the list just isn't kept.
  }
  announce();
}

/** Adds a gift to the top of the list (or moves it there if it is already listed). */
export function rememberSent(storage: SentStorage | null, gift: SentGift): void {
  if (!ROOM_ID_PATTERN.test(gift.id)) return;
  const rest = readSent(storage).filter((g) => g.id !== gift.id);
  const key = gift.key && KEY_PATTERN.test(gift.key) ? { key: gift.key } : {};
  write(storage, [{ id: gift.id, to: gift.to.trim(), at: gift.at, ...key }, ...rest].slice(0, SENT_MAX));
}

/** The sender's key for a gift made in this browser, or null if this browser has none for it. */
export function ownerKeyFor(id: string): string | null {
  return readSent(localStore()).find((g) => g.id === id)?.key ?? null;
}

/** Replaces the whole list (checked, newest first, at most SENT_MAX), as when one is brought in from a code. */
export function writeSentList(storage: SentStorage | null, list: readonly SentGift[]): void {
  write(storage, parseSent(JSON.stringify(list)));
}

export function forgetSent(storage: SentStorage | null, id: string): void {
  write(
    storage,
    readSent(storage).filter((g) => g.id !== id),
  );
}

export function clearSent(storage: SentStorage | null): void {
  write(storage, []);
}

/** The browser's localStorage, or null where there is none or it is blocked. */
export function localStore(): SentStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/* ---------- Following the list ---------- */

const listeners = new Set<() => void>();
let cache: { raw: string | null; list: SentGift[] } | null = null;

function announce() {
  cache = null;
  for (const listener of listeners) listener();
}

/** Calls `listener` whenever the list changes, here or in another tab of this browser. */
export function subscribeSent(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SENT_KEY || event.key === null) {
      cache = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export const NO_SENT: SentGift[] = [];

/** The list as it is now; the same array until it changes, as useSyncExternalStore needs. */
export function sentSnapshot(): SentGift[] {
  const storage = localStore();
  let raw: string | null = null;
  try {
    raw = storage?.getItem(SENT_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (cache && cache.raw === raw) return cache.list;
  const list = raw ? parseSent(raw) : NO_SENT;
  cache = { raw, list };
  return list;
}
