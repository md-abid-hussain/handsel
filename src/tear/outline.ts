/**
 * Growable flat list of x,y pairs. Builders reuse these between pieces, so
 * once warm they allocate nothing per point.
 */
export class Outline {
  data: Float64Array = new Float64Array(128);
  /** Number of points (pairs) in use. */
  n = 0;

  clear(): void {
    this.n = 0;
  }

  push(x: number, y: number): void {
    const i = this.n * 2;
    if (i + 2 > this.data.length) {
      const grown = new Float64Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data[i] = x;
    this.data[i + 1] = y;
    this.n++;
  }

  x(i: number): number {
    return this.data[i * 2]!;
  }

  y(i: number): number {
    return this.data[i * 2 + 1]!;
  }

  /** Appends every point of `src`, last to first. */
  appendReversed(src: Outline): void {
    for (let i = src.n - 1; i >= 0; i--) this.push(src.x(i), src.y(i));
  }

  /** A plain copy of the points in use (for tests and debugging). */
  toArray(): number[] {
    return Array.from(this.data.subarray(0, this.n * 2));
  }
}
