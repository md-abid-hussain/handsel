/**
 * Opening a sealed ticket on a saved gift: one request to the server, and
 * what to show for each answer it can give. Pure apart from the fetch.
 */
import type { RevealMemory, Revealed } from "./reveals";
import { type AskerHeaders, type FetchLike, type UnlockResult, requestUnlock } from "./server";

export type UnlockView =
  /** Nothing asked yet: foil intact, or the question waiting for an answer. */
  | { phase: "sealed" }
  | { phase: "asking" }
  | { phase: "wrong"; triesLeft: number }
  | { phase: "needs_answer" }
  /** Too many wrong answers: the server will listen again in a few minutes. */
  | { phase: "wait" }
  /** No network, or the server failed: the same request can be tried again. */
  | { phase: "failed"; reason: "offline" | "server" }
  /** The gift is time-locked, the ticket is gone, or every place in a limited gift is taken: retrying will not help. */
  | { phase: "closed"; reason: "locked" | "not_found" | "limit_reached" }
  | { phase: "open"; code: string; url: string };

/** What a server answer means for the ticket on screen. */
export function viewFor(result: UnlockResult): UnlockView {
  if (result.ok) return { phase: "open", code: result.code, url: result.url };
  switch (result.reason) {
    case "wrong_answer":
      return { phase: "wrong", triesLeft: result.triesLeft };
    case "too_many_tries":
      return { phase: "wait" };
    case "needs_answer":
      return { phase: "needs_answer" };
    case "locked":
    case "not_found":
    case "limit_reached":
      return { phase: "closed", reason: result.reason };
    case "offline":
    case "server":
      return { phase: "failed", reason: result.reason };
  }
}

export interface Unlocker {
  get(): UnlockView;
  subscribe(listener: () => void): () => void;
  /** Asks the server to open the ticket. `answer` is required for a question lock. */
  unlock(answer?: string): Promise<UnlockView>;
  /** Repeats the last request, with the same answer. */
  retry(): Promise<UnlockView>;
}

export interface UnlockerOptions {
  fetch: FetchLike;
  giftId: string;
  objectId: string;
  memory: RevealMemory;
  /** Who is asking, looked up for each request (see AskerHeaders). */
  asker?: () => AskerHeaders;
  /** Called once, when the server hands the code and link over. */
  onOpen?: (revealed: Revealed) => void;
}

export function createUnlocker({ fetch, giftId, objectId, memory, asker, onOpen }: UnlockerOptions): Unlocker {
  const remembered = memory.get(giftId, objectId);
  let view: UnlockView = remembered ? { phase: "open", ...remembered } : { phase: "sealed" };
  let lastAnswer: string | undefined;
  const listeners = new Set<() => void>();

  const set = (next: UnlockView) => {
    view = next;
    for (const l of listeners) l();
  };

  async function unlock(answer?: string): Promise<UnlockView> {
    if (view.phase === "asking" || view.phase === "open") return view;
    lastAnswer = answer;
    set({ phase: "asking" });
    const result = await requestUnlock(fetch, giftId, objectId, answer, asker?.());
    const next = viewFor(result);
    if (next.phase === "open") {
      const revealed = { code: next.code, url: next.url };
      memory.set(giftId, objectId, revealed);
      set(next);
      onOpen?.(revealed);
    } else {
      set(next);
    }
    return view;
  }

  return {
    get: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    unlock,
    retry: () => unlock(lastAnswer),
  };
}
