/**
 * What this browser has already been shown of a saved gift's tickets, kept
 * for the rest of the browser session (sessionStorage), so a refresh does not
 * ask for the foil or the answer again. Falls back to memory.
 */
import type { KeyValueStorage } from "./marks";
import { safeHttpsUrl } from "./paper";

export interface Revealed {
  code: string;
  url: string;
}

export interface RevealMemory {
  get(giftId: string, objectId: string): Revealed | null;
  set(giftId: string, objectId: string, value: Revealed): void;
}

export function revealedKey(giftId: string, objectId: string): string {
  return `tear-here:unlocked:${giftId}:${objectId}`;
}

function parse(raw: string | null): Revealed | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Revealed> | null;
    if (!value || typeof value.code !== "string" || typeof value.url !== "string") return null;
    // Anything that is not a clean https link is dropped rather than shown.
    return { code: value.code, url: value.url ? (safeHttpsUrl(value.url) ?? "") : "" };
  } catch {
    return null;
  }
}

export function createRevealMemory(getStorage: () => KeyValueStorage | null): RevealMemory {
  const memory = new Map<string, Revealed>();
  const storage = (): KeyValueStorage | null => {
    try {
      return getStorage();
    } catch {
      return null;
    }
  };
  return {
    get(giftId, objectId) {
      const key = revealedKey(giftId, objectId);
      const held = memory.get(key);
      if (held) return held;
      try {
        return parse(storage()?.getItem(key) ?? null);
      } catch {
        return null;
      }
    },
    set(giftId, objectId, value) {
      const key = revealedKey(giftId, objectId);
      memory.set(key, value);
      try {
        storage()?.setItem(key, JSON.stringify(value));
      } catch {
        // Kept in memory for this page only.
      }
    },
  };
}

let shared: RevealMemory | null = null;

/** The app-wide memory, backed by window.sessionStorage. Created on first use, never at import. */
export function sessionReveals(): RevealMemory {
  shared ??= createRevealMemory(() => (typeof window === "undefined" ? null : window.sessionStorage));
  return shared;
}
