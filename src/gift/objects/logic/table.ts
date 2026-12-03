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

/** Below this table width everything lies in one column, as on a phone. */
export const SPREAD_MIN = 672;
/** A thing on the table is never narrower than this, nor wider, CSS px. */
export const COLUMN_MIN = 320;
export const COLUMN_MAX = 400;

export interface TablePlan {
  /** "stack": one column, things in order. "spread": side by side, packed like things put down on a table. */
  mode: "stack" | "spread";
  columns: number;
  /** Width of each thing, CSS px. */
  columnWidth: number;
  /** Space between columns and between things in a column, CSS px. */
  gapX: number;
  gapY: number;
}

/**
 * How the things lie on a table `width` px wide: as many side by side as
 * fit at a comfortable size (up to three), never more than there are things.
 */
export function tablePlan(width: number, count: number): TablePlan {
  const gapX = width >= 1100 ? 56 : 32;
  const gapY = width >= 1100 ? 48 : 32;
  if (!(width >= SPREAD_MIN) || count < 2) {
    return { mode: "stack", columns: 1, columnWidth: Math.min(COLUMN_MAX, Math.max(0, width)), gapX, gapY };
  }
  let columns = 1;
  for (let n = Math.min(3, count); n >= 2; n--) {
    if ((width - (n - 1) * gapX) / n >= COLUMN_MIN) {
      columns = n;
      break;
    }
  }
  const columnWidth = Math.floor(Math.min(COLUMN_MAX, (width - (columns - 1) * gapX) / columns));
  return { mode: columns > 1 ? "spread" : "stack", columns, columnWidth, gapX, gapY };
}

export interface Placed {
  x: number;
  y: number;
}

/**
 * Puts each thing, in order, at the top of the column with the most room
 * left (the leftmost when two are level), so tall and short things pack
 * together without gaps. A column with less in it is drawn down to the
 * middle of the others, so the table has a centre rather than a ragged
 * bottom edge. Returns where each lies and how tall it all is.
 */
export function packColumns(heights: readonly number[], plan: TablePlan): { at: Placed[]; height: number; width: number } {
  const columns = Math.max(1, plan.columns);
  const filled = new Array<number>(columns).fill(0);
  const at: Placed[] = [];
  const columnOf: number[] = [];
  for (const raw of heights) {
    const h = Number.isFinite(raw) && raw > 0 ? raw : 0;
    let col = 0;
    for (let c = 1; c < columns; c++) if ((filled[c] ?? 0) < (filled[col] ?? 0) - 0.5) col = c;
    at.push({ x: col * (plan.columnWidth + plan.gapX), y: filled[col] ?? 0 });
    columnOf.push(col);
    filled[col] = (filled[col] ?? 0) + h + plan.gapY;
  }
  const height = Math.max(0, ...filled.map((f) => f - plan.gapY));
  at.forEach((p, i) => {
    const own = (filled[columnOf[i] ?? 0] ?? 0) - plan.gapY;
    if (own > 0) p.y += Math.round((height - own) / 2);
  });
  const used = Math.min(columns, Math.max(1, heights.length));
  return { at, height, width: used * plan.columnWidth + (used - 1) * plan.gapX };
}

export const HELD_MAX_SCALE = 1.32;
/**
 * How much larger each kind of thing may be drawn in the hand: photographs
 * as large as the screen allows, the letter to a comfortable reading size,
 * the ticket so its code is easy to read and copy.
 */
export const HELD_MAX_BY_TYPE: Readonly<Record<string, number>> = {
  photos: 2.2,
  letter: 1.6,
  ticket: 1.5,
  coupons: 1.4,
  voice: 1.4,
};
/** Space kept clear either side of a held object, CSS px. */
export const HELD_GUTTER = 16;

/** Room kept above and below a held object for the way back, CSS px. */
export const HELD_HEADROOM = 124;

/**
 * How much larger an object is drawn while it is held: as large as the
 * screen allows, up to `max` (HELD_MAX_SCALE unless its kind allows more), and never smaller than it lies on the
 * table. Something too tall to fit even at its own size stays that size and
 * scrolls.
 */
export function heldScale(
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
  max: number = HELD_MAX_SCALE,
): number {
  if (!(width > 0)) return 1;
  const most = max > 1 ? max : 1;
  const across = (viewportWidth - HELD_GUTTER * 2) / width;
  const down = height > 0 ? (viewportHeight - HELD_HEADROOM) / height : most;
  return Math.round(Math.max(1, Math.min(most, across, down)) * 100) / 100;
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
