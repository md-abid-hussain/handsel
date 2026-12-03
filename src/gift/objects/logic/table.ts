/**
 * Where the things from the box lie on the table, and how one is lifted
 * off it. Pure, so it runs in Node tests.
 */

export interface Rest {
  /** Offset from its place in the grid, CSS px. */
  dx: number;
  dy: number;
  /** Degrees. */
  rotate: number;
}

/** Tipped out of a box: nothing square, nothing lined up. Repeats after six. */
const LOOSE: readonly Rest[] = [
  { dx: -14, dy: 6, rotate: -4.5 },
  { dx: 10, dy: 34, rotate: 3.2 },
  { dx: 4, dy: -4, rotate: -2.4 },
  { dx: -8, dy: 22, rotate: 5 },
  { dx: 16, dy: 2, rotate: -3.4 },
  { dx: -6, dy: 26, rotate: 2.2 },
];

export function looseRest(index: number): Rest {
  return LOOSE[((index % LOOSE.length) + LOOSE.length) % LOOSE.length] ?? { dx: 0, dy: 0, rotate: 0 };
}

/**
 * How many things lie side by side in the loose layout: two from 900 px,
 * three from 1240 px, never more than there are things, and four things lie
 * two and two rather than three and one.
 */
export function looseColumns(viewportWidth: number, count: number): number {
  const fit = viewportWidth >= 1240 ? 3 : 2;
  if (count === 4) return 2;
  return Math.max(1, Math.min(fit, count));
}

export const HELD_MAX_SCALE = 1.32;
/** Space kept clear either side of a held object, CSS px. */
export const HELD_GUTTER = 16;

/** Room kept above and below a held object for the way back, CSS px. */
export const HELD_HEADROOM = 104;

/**
 * How much larger an object is drawn while it is held: as large as the
 * screen allows, up to HELD_MAX_SCALE, and never smaller than it lies on the
 * table. Something too tall to fit even at its own size stays that size and
 * scrolls.
 */
export function heldScale(width: number, height: number, viewportWidth: number, viewportHeight: number): number {
  if (!(width > 0)) return 1;
  const across = (viewportWidth - HELD_GUTTER * 2) / width;
  const down = height > 0 ? (viewportHeight - HELD_HEADROOM) / height : HELD_MAX_SCALE;
  return Math.round(Math.max(1, Math.min(HELD_MAX_SCALE, across, down)) * 100) / 100;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * The offset that makes something at `to` look as if it were still at
 * `from`, in the coordinates of a parent drawn at `parentScale`.
 */
export function flipOffset(from: Point, to: Point, parentScale = 1): Point {
  const s = parentScale > 0 ? parentScale : 1;
  return { x: (from.x - to.x) / s, y: (from.y - to.y) / s };
}

/** Pointer position over a box as -1 to 1 each way, 0 at its middle. */
export function pointerLean(px: number, py: number, box: { left: number; top: number; width: number; height: number }): Point {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  if (!(box.width > 0) || !(box.height > 0)) return { x: 0, y: 0 };
  return {
    x: clamp((px - (box.left + box.width / 2)) / (box.width / 2)),
    y: clamp((py - (box.top + box.height / 2)) / (box.height / 2)),
  };
}
