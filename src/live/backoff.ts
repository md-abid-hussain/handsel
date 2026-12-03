import { CLOSE_CODES } from "../../netlify/server/close-codes.ts";

export const BACKOFF_BASE_MS = 400;
export const BACKOFF_MAX_MS = 8000;

/** Exponential backoff with jitter: a random delay in [exp / 2, exp]. */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const exp = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempt));
  return Math.round(exp / 2 + (random() * exp) / 2);
}

/**
 * Delay before reconnecting after a socket closed with `code`, or null when
 * the client must not reconnect. `attempt` counts failures since the last
 * welcome, so a server restart is retried at once only the first time.
 */
export function reconnectDelay(code: number, attempt: number, random: () => number = Math.random): number | null {
  // Another tab took over, or the sender deleted the gift: nothing to come back to.
  if (code === CLOSE_CODES.replaced || code === CLOSE_CODES.gone) return null;
  if (code === CLOSE_CODES.restarting && attempt === 0) return 0;
  return backoffDelay(attempt, random);
}
