/**
 * Decides which pointer positions become stroke points: one only after the
 * pointer has travelled a minimum distance, so point counts (and network
 * messages) stay small. Pure; positions are normalised to the element.
 */
export class PointSampler {
  private readonly min2: number;
  private lx = 0;
  private ly = 0;
  /** Height / width of the element, so distance is measured in widths both ways. */
  private aspect = 1;

  constructor(minDistance: number) {
    this.min2 = minDistance * minDistance;
  }

  start(x: number, y: number, aspect: number): void {
    this.lx = x;
    this.ly = y;
    this.aspect = aspect > 0 ? aspect : 1;
  }

  /** True (and remembered) if (x, y) is far enough from the last accepted point. */
  accept(x: number, y: number): boolean {
    const dx = x - this.lx;
    const dy = (y - this.ly) * this.aspect;
    if (dx * dx + dy * dy < this.min2) return false;
    this.lx = x;
    this.ly = y;
    return true;
  }
}
