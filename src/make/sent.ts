/**
 * The gifts this browser has wrapped, so a sender who loses the address of a
 * gift's page can find it again. There are no accounts: the list lives in
 * localStorage on this device, holds only the gift's id, who it was for and
 * when it was made, and is never sent anywhere.
 *
 * Kept apart from the make screens (no CSS, no React components) so the
 * shared header can ask whether the list is empty without loading them.
 */
import { useSyncExternalStore } from "react";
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
}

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
    list.push({ id: item.id, to: item.to.slice(0, 60), at: item.at });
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
  write(storage, [{ id: gift.id, to: gift.to.trim(), at: gift.at }, ...rest].slice(0, SENT_MAX));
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

/* ---------- Following the list from components ---------- */

const listeners = new Set<() => void>();
let cache: { raw: string | null; list: SentGift[] } | null = null;

function announce() {
  cache = null;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab of this browser added or removed a gift.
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

const NONE: SentGift[] = [];

function snapshot(): SentGift[] {
  const storage = localStore();
  let raw: string | null = null;
  try {
    raw = storage?.getItem(SENT_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (cache && cache.raw === raw) return cache.list;
  const list = raw ? parseSent(raw) : NONE;
  cache = { raw, list };
  return list;
}

/** The list of sent gifts in this browser, newest first; re-renders when it changes. */
export function useSentGifts(): SentGift[] {
  return useSyncExternalStore(subscribe, snapshot, () => NONE);
}
