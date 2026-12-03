/**
 * Remembers which coupons were redeemed and which tickets were revealed, so
 * they stay that way on the next visit. Uses localStorage when it can and
 * falls back to memory (private mode, storage full, no window).
 */

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface MarkStore {
  has(key: string): boolean;
  mark(key: string): void;
}

const PREFIX = "tear-here:";

export function redeemKey(objectId: string, index: number): string {
  return `${PREFIX}redeemed:${objectId}:${index}`;
}

export function revealKey(objectId: string): string {
  return `${PREFIX}revealed:${objectId}`;
}

/**
 * `getStorage` is called each time, not once, so a store made before the page
 * can reach storage still finds it later.
 */
export function createMarkStore(getStorage: () => KeyValueStorage | null): MarkStore {
  const memory = new Set<string>();
  const storage = (): KeyValueStorage | null => {
    try {
      return getStorage();
    } catch {
      return null;
    }
  };
  return {
    has(key) {
      if (memory.has(key)) return true;
      try {
        return storage()?.getItem(key) === "1";
      } catch {
        return false;
      }
    },
    mark(key) {
      memory.add(key);
      try {
        storage()?.setItem(key, "1");
      } catch {
        // Kept in memory for this visit only.
      }
    },
  };
}

let shared: MarkStore | null = null;

/** The app-wide store, backed by window.localStorage. Created on first use, never at import. */
export function browserMarks(): MarkStore {
  shared ??= createMarkStore(() => (typeof window === "undefined" ? null : window.localStorage));
  return shared;
}
