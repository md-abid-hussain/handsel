/**
 * A coarse record of how much scratch-off foil is gone. The foil is split
 * into a grid; a cell counts as scratched once its centre has been under the
 * coin. Pure maths, so it never has to read pixels back from a canvas.
 */

/** Share of the foil that must be scratched before the rest falls away. */
export const REVEAL_AT = 0.55;

export interface Coverage {
  readonly cols: number;
  readonly rows: number;
  readonly cells: Uint8Array;
  marked: number;
}

export function createCoverage(cols: number, rows: number): Coverage {
  const c = Math.max(1, Math.floor(cols));
  const r = Math.max(1, Math.floor(rows));
  return { cols: c, rows: r, cells: new Uint8Array(c * r), marked: 0 };
}

/** Fraction of cells scratched, 0 to 1. */
export function coverageOf(grid: Coverage): number {
  return grid.marked / grid.cells.length;
}

export function isRevealed(grid: Coverage, threshold: number = REVEAL_AT): boolean {
  return coverageOf(grid) >= threshold;
}

/** Squared distance from point p to the segment a-b. */
function distanceSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len > 0 ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  const ex = px - (ax + t * dx);
  const ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

/**
 * Marks the cells under a stroke of the given radius from a to b. Points are
 * in the foil's own units (`width` by `height`, CSS pixels). Returns how many
 * cells were newly scratched.
 */
export function scratch(
  grid: Coverage,
  a: { x: number; y: number },
  b: { x: number; y: number },
  radius: number,
  width: number,
  height: number,
): number {
  if (!(width > 0) || !(height > 0) || !(radius > 0)) return 0;
  const cw = width / grid.cols;
  const ch = height / grid.rows;
  const r2 = radius * radius;
  const c0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - radius) / cw));
  const c1 = Math.min(grid.cols - 1, Math.floor((Math.max(a.x, b.x) + radius) / cw));
  const r0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - radius) / ch));
  const r1 = Math.min(grid.rows - 1, Math.floor((Math.max(a.y, b.y) + radius) / ch));
  let added = 0;
  for (let row = r0; row <= r1; row++) {
    const cy = (row + 0.5) * ch;
    for (let col = c0; col <= c1; col++) {
      const i = row * grid.cols + col;
      if (grid.cells[i]) continue;
      const cx = (col + 0.5) * cw;
      if (distanceSq(cx, cy, a.x, a.y, b.x, b.y) <= r2) {
        grid.cells[i] = 1;
        added += 1;
      }
    }
  }
  grid.marked += added;
  return added;
}
