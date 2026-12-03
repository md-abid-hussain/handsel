/**
 * A small stack of photographic prints: which one is on top, and how each
 * lies. Pure, so it runs in Node tests.
 */

/** Front first: index 0 of the result is the photo on top. */
export function initialOrder(count: number): number[] {
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, i) => i);
}

/** The top print goes to the bottom of the stack. */
export function nextOrder(order: readonly number[]): number[] {
  if (order.length < 2) return [...order];
  const [top, ...rest] = order;
  return top === undefined ? [...order] : [...rest, top];
}

/** The bottom print comes back to the top. */
export function previousOrder(order: readonly number[]): number[] {
  if (order.length < 2) return [...order];
  const last = order[order.length - 1];
  return last === undefined ? [...order] : [last, ...order.slice(0, -1)];
}

export interface PrintPose {
  /** Degrees. */
  rotate: number;
  /** Offset from the stack's centre, CSS px. */
  x: number;
  y: number;
}

/** Each print has its own slight angle, so the stack never looks squared up. */
const LEAN = [-2.2, 3.4, -4.6, 2.6] as const;
const SHIFT = [
  [0, 0],
  [9, 5],
  [-8, 9],
  [6, -6],
] as const;

/**
 * How a print lies: its own lean, fanning out a little more the deeper it
 * sits. `depth` 0 is the top of the stack.
 */
export function printPose(photoIndex: number, depth: number): PrintPose {
  const i = ((photoIndex % LEAN.length) + LEAN.length) % LEAN.length;
  const d = Math.max(0, Math.min(3, depth));
  const lean = LEAN[i] ?? 0;
  const [sx, sy] = SHIFT[i] ?? [0, 0];
  if (d === 0) return { rotate: lean * 0.4, x: 0, y: 0 };
  return { rotate: lean * (1 + d * 0.35), x: sx * (0.6 + d * 0.4), y: sy * 0.5 + d * 3 };
}

/** Alt text for a print: its caption, or a plain word. */
export function photoAlt(caption: string): string {
  return caption.trim() || "Photo";
}

/** "0:07", "1:05": a recording's time, rounded down to the second. */
export function clockTime(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
