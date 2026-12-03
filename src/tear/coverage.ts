/**
 * Coarse, deterministic record of how much paper is gone. A cell counts as
 * torn when its centre lies inside any hole outline (non-zero winding, like
 * canvas fill). Pure maths: never reads pixels back.
 */
import { GRID } from "./tuning";

export class CoverageGrid {
  readonly size: number;
  readonly cells: Uint8Array;
  private marked = 0;
  // Scratch for scanline crossings, grown as needed.
  private xs = new Float64Array(32);
  private ws = new Int8Array(32);

  constructor(size: number = GRID) {
    this.size = size;
    this.cells = new Uint8Array(size * size);
  }

  /** Fraction of cells torn, 0 to 1. */
  get fraction(): number {
    return this.marked / this.cells.length;
  }

  get count(): number {
    return this.marked;
  }

  clear(): void {
    this.cells.fill(0);
    this.marked = 0;
  }

  /**
   * Marks the cells whose centres lie inside a closed polygon given as flat
   * normalised x,y pairs (`n` points). Returns how many cells were newly marked.
   */
  markPolygon(data: ArrayLike<number>, n: number): number {
    if (n < 3) return 0;
    const size = this.size;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const y = data[i * 2 + 1]!;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const r0 = Math.max(0, Math.ceil(minY * size - 0.5));
    const r1 = Math.min(size - 1, Math.floor(maxY * size - 0.5));
    let added = 0;
    for (let r = r0; r <= r1; r++) {
      const cy = (r + 0.5) / size;
      const count = this.crossings(data, n, cy);
      // Walk crossings left to right, tracking the winding number.
      let wind = 0;
      for (let i = 0; i < count - 1; i++) {
        wind += this.ws[i]!;
        if (wind === 0) continue;
        const c0 = Math.max(0, Math.ceil(this.xs[i]! * size - 0.5));
        const c1 = Math.min(size - 1, Math.ceil(this.xs[i + 1]! * size - 0.5) - 1);
        for (let c = c0; c <= c1; c++) {
          if (this.cover(r * size + c)) added++;
        }
      }
    }
    this.marked += added;
    return added;
  }

  /** True if normalised point (x, y) lies in a marked cell. */
  has(x: number, y: number): boolean {
    const idx = this.index(x, y);
    return idx >= 0 && this.cells[idx] === 1;
  }

  /** Cell index for a normalised point, or -1 outside the grid. */
  protected index(x: number, y: number): number {
    const c = Math.floor(x * this.size);
    const r = Math.floor(y * this.size);
    if (c < 0 || r < 0 || c >= this.size || r >= this.size) return -1;
    return r * this.size + c;
  }

  /** Marks one cell; true if it was not marked before. */
  protected cover(idx: number): boolean {
    if (this.cells[idx] !== 0) return false;
    this.cells[idx] = 1;
    return true;
  }

  /** Sorted x positions (and directions) where the polygon's edges cross y. */
  private crossings(data: ArrayLike<number>, n: number, y: number): number {
    let count = 0;
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1;
      const y0 = data[i * 2 + 1]!;
      const y1 = data[j * 2 + 1]!;
      // Half-open rule so a vertex exactly on the scanline counts once.
      const up = y0 <= y && y1 > y;
      const down = y1 <= y && y0 > y;
      if (!up && !down) continue;
      const x0 = data[i * 2]!;
      const x1 = data[j * 2]!;
      const x = x0 + ((y - y0) * (x1 - x0)) / (y1 - y0);
      if (count === this.xs.length) this.grow();
      // Insertion sort: crossing counts per row are small.
      let k = count++;
      while (k > 0 && this.xs[k - 1]! > x) {
        this.xs[k] = this.xs[k - 1]!;
        this.ws[k] = this.ws[k - 1]!;
        k--;
      }
      this.xs[k] = x;
      this.ws[k] = up ? 1 : -1;
    }
    return count;
  }

  private grow(): void {
    const xs = new Float64Array(this.xs.length * 2);
    xs.set(this.xs);
    const ws = new Int8Array(this.ws.length * 2);
    ws.set(this.ws);
    this.xs = xs;
    this.ws = ws;
  }
}

/**
 * A finer grid that remembers which stroke tore each cell first, and how far
 * along it. Loose fibres use it to avoid hanging into holes that were already
 * there: another stroke's, or this stroke's own from further back. The
 * stroke's own crack tip just ahead (torn moments ago) does not count.
 * Pure and deterministic, so the picture never depends on reading pixels.
 */
export class TornMask extends CoverageGrid {
  private readonly owner: Int32Array;
  private readonly arcs: Float32Array;
  private key = 0;
  private arc = 0;

  constructor(size: number) {
    super(size);
    this.owner = new Int32Array(size * size);
    this.arcs = new Float32Array(size * size);
  }

  /** Marks a hole torn by stroke `key` (non-zero) at arc length `arc`. */
  markTorn(data: ArrayLike<number>, n: number, key: number, arc: number): void {
    this.key = key;
    this.arc = arc;
    this.markPolygon(data, n);
  }

  /** True if (x, y) was torn by another stroke, or by stroke `key` more than `recent` before `arc`. */
  tornBefore(x: number, y: number, key: number, arc: number, recent: number): boolean {
    const idx = this.index(x, y);
    if (idx < 0 || this.cells[idx] === 0) return false;
    return this.owner[idx] !== key || this.arcs[idx]! < arc - recent;
  }

  override clear(): void {
    super.clear();
    this.owner.fill(0);
    this.arcs.fill(0);
  }

  protected override cover(idx: number): boolean {
    if (!super.cover(idx)) return false;
    this.owner[idx] = this.key;
    this.arcs[idx] = this.arc;
    return true;
  }
}
