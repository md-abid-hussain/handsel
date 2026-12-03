const STORAGE_KEY = "tear-here:client-id";
const VALID_ID = /^[A-Za-z0-9_-]{16,64}$/;

export type IdStorage = Pick<Storage, "getItem" | "setItem">;

export function newClientId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Reads the id from storage, creating and saving one if needed. Never throws. */
export function loadClientId(storage: IdStorage | null, create: () => string = newClientId): string {
  try {
    const stored = storage?.getItem(STORAGE_KEY);
    if (stored && VALID_ID.test(stored)) return stored;
  } catch {
    // Storage blocked (private mode, sandboxed iframe): fall through.
  }
  const id = create();
  try {
    storage?.setItem(STORAGE_KEY, id);
  } catch {
    // Kept in memory for this page only.
  }
  return id;
}

function browserStorage(): IdStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

let cached: string | null = null;

/** Random, private id that stays the same for this browser. */
export function getClientId(): string {
  cached ??= loadClientId(browserStorage());
  return cached;
}
