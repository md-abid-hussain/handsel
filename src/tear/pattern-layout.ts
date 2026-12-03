/**
 * Where every printed motif goes. Pure maths, no DOM: the layout is a list of
 * flat shapes in paper-width units (x in [0, 1], y in [0, aspect]), each on
 * one ink plate. draw-paper.ts prints them.
 */
import { rng } from "../../shared/rng";
import type { PatternKind } from "./contract";

export type Prim =
  | { kind: "disc"; ink: number; x: number; y: number; r: number }
  /** Closed polygon, flat x,y pairs, always wound the same way as canvas arcs. */
  | { kind: "poly"; ink: number; pts: number[] }
  /** Open polyline stroked with round caps. */
  | { kind: "line"; ink: number; pts: number[]; width: number };

export interface Shift {
  x: number;
  y: number;
}

export interface PatternLayout {
  prims: Prim[];
  /** Mis-registration of each ink plate, in paper widths. */
  shifts: Shift[];
  /** Mis-registration of the knock-out in the ground plate. */
  groundShift: Shift;
}

const TAU = Math.PI * 2;

class Layout {
  readonly prims: Prim[] = [];
  readonly rand: () => number;
  readonly aspect: number;
  readonly inks: number;

  constructor(seed: number, aspect: number, inks: number) {
    this.rand = rng(seed);
    this.aspect = aspect;
    this.inks = Math.max(1, inks);
  }

  private ink(i: number): number {
    return i % this.inks;
  }

  disc(ink: number, x: number, y: number, r: number): void {
    this.prims.push({ kind: "disc", ink: this.ink(ink), x, y, r });
  }

  poly(ink: number, pts: number[]): void {
    let area = 0;
    for (let i = 0; i < pts.length; i += 2) {
      const j = (i + 2) % pts.length;
      area += pts[i]! * pts[j + 1]! - pts[j]! * pts[i + 1]!;
    }
    // Same winding for every shape, so overlaps on one plate stay filled (non-zero rule).
    if (area < 0) {
      const flipped: number[] = [];
      for (let i = pts.length - 2; i >= 0; i -= 2) flipped.push(pts[i]!, pts[i + 1]!);
      pts = flipped;
    }
    this.prims.push({ kind: "poly", ink: this.ink(ink), pts });
  }

  line(ink: number, pts: number[], width: number): void {
    this.prims.push({ kind: "line", ink: this.ink(ink), pts, width });
  }

  /** Calls fn once per cell of a jittered grid that overfills the paper. */
  grid(cell: number, fn: (x: number, y: number) => void): void {
    const cols = Math.ceil(1 / cell) + 1;
    const rows = Math.ceil(this.aspect / cell) + 1;
    for (let r = -1; r < rows; r++) {
      for (let c = -1; c < cols; c++) fn((c + this.rand()) * cell, (r + this.rand()) * cell);
    }
  }

  /** Index chosen with the given relative weights. */
  pick(weights: readonly number[]): number {
    let total = 0;
    for (const w of weights) total += w;
    let t = this.rand() * total;
    for (let i = 0; i < weights.length; i++) {
      t -= weights[i]!;
      if (t < 0) return i;
    }
    return weights.length - 1;
  }

  shift(size: number): Shift {
    const a = this.rand() * TAU;
    const m = size * (0.6 + 0.4 * this.rand());
    return { x: Math.cos(a) * m, y: Math.sin(a) * m };
  }
}

// ------------------------------------------------------------------ shapes

function regular(cx: number, cy: number, r: number, n: number, rot: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return pts;
}

function star(cx: number, cy: number, outer: number, inner: number, points: number, rot: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = rot + (i / (points * 2)) * TAU;
    const r = i % 2 === 0 ? outer : inner;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return pts;
}

/** A slightly wobbly circle, like a hand-cut stencil. */
function blob(rand: () => number, cx: number, cy: number, r: number, wobble: number, n: number): number[] {
  const p1 = rand() * TAU;
  const p2 = rand() * TAU;
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const k = 1 + wobble * (0.6 * Math.sin(2 * a + p1) + 0.4 * Math.sin(3 * a + p2));
    pts.push(cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k);
  }
  return pts;
}

function halfDisc(cx: number, cy: number, r: number, rot: number): number[] {
  const pts: number[] = [];
  const n = 12;
  for (let i = 0; i <= n; i++) {
    const a = rot + (i / n) * Math.PI;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return pts;
}

/** Pointed leaf from (x0, y0) to (x1, y1), `width` at its widest. */
function almond(x0: number, y0: number, x1: number, y1: number, width: number): number[] {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const n = 8;
  const pts: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const w = width * 0.5 * Math.sin(Math.PI * t) ** 0.8;
    pts.push(x0 + dx * t + nx * w, y0 + dy * t + ny * w);
  }
  for (let i = n - 1; i > 0; i--) {
    const t = i / n;
    const w = width * 0.5 * Math.sin(Math.PI * t) ** 0.8;
    pts.push(x0 + dx * t - nx * w, y0 + dy * t - ny * w);
  }
  return pts;
}

// ---------------------------------------------------------------- patterns

/** Cream ground; cranberry (0), marigold (1), navy (2), blush (3) cut-paper confetti. */
function confetti(l: Layout): void {
  const { rand } = l;
  l.grid(0.105, (x, y) => {
    const ink = l.pick([0.3, 0.27, 0.19, 0.24]);
    const s = 0.017 + rand() * 0.015;
    const rot = rand() * TAU;
    const t = rand();
    if (t < 0.22) {
      l.disc(ink, x, y, s * 0.8);
    } else if (t < 0.42) {
      l.poly(ink, regular(x, y, s * 1.2, 3, rot));
    } else if (t < 0.6) {
      const c = Math.cos(rot) * s;
      const n = Math.sin(rot) * s;
      l.line(ink, [x - c, y - n, x + c, y + n], s * 0.62);
    } else if (t < 0.74) {
      l.poly(ink, halfDisc(x, y, s * 1.05, rot));
    } else if (t < 0.88) {
      const a = s * 0.95;
      l.line(
        ink,
        [x + Math.cos(rot - 1) * a, y + Math.sin(rot - 1) * a, x, y, x + Math.cos(rot + 1) * a, y + Math.sin(rot + 1) * a],
        s * 0.42,
      );
    } else {
      l.poly(ink, regular(x, y, s * 0.95, 4, rot));
    }
  });
  l.grid(0.055, (x, y) => {
    if (rand() < 0.3) l.disc(rand() < 0.5 ? 2 : 0, x, y, 0.0038 + rand() * 0.0026);
  });
}

/** Cranberry ground; cream (0) and blush (1) diagonal stripes of uneven widths. */
function stripes(l: Layout): void {
  const { rand, aspect } = l;
  const k = Math.SQRT1_2;
  // q runs across the stripes (towards the bottom right), r along them.
  const band = (ink: number, q0: number, q1: number) => {
    const r = 1.6;
    const at = (q: number, s: number) => [q * k + s * k, q * k - s * k];
    l.poly(ink, [...at(q0, -r), ...at(q0, r), ...at(q1, r), ...at(q1, -r)]);
  };
  const qMax = (1 + aspect) * k;
  let q = -0.09 + rand() * 0.04;
  while (q < qMax + 0.05) {
    const wide = 0.046 + rand() * 0.026;
    band(0, q, q + wide);
    q += wide;
    // Now and then the blush plate overlaps the cream one: a darker overprint line.
    q += rand() < 0.3 ? -0.006 : 0.01 + rand() * 0.012;
    const mid = 0.016 + rand() * 0.016;
    band(1, q, q + mid);
    q += mid + 0.008 + rand() * 0.008;
    const pin = 0.0055 + rand() * 0.004;
    band(0, q, q + pin);
    q += pin + 0.045 + rand() * 0.035;
  }
}

/** Navy ground; marigold (0), cream (1), blush (2) starbursts, stars and sparkles. */
function stars(l: Layout): void {
  const { rand } = l;
  l.grid(0.32, (x, y) => {
    if (rand() > 0.9) return;
    const size = 0.05 + rand() * 0.032;
    const rays = 8 + 2 * Math.floor(rand() * 3);
    const ink = rand() < 0.62 ? 0 : 1;
    const rot = rand() * TAU;
    for (let i = 0; i < rays; i++) {
      const a = rot + (i / rays) * TAU;
      const len = size * (i % 2 === 1 ? 0.58 : 1) * (0.92 + rand() * 0.16);
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const bw = size * 0.075;
      l.poly(ink, [x - dy * bw, y + dx * bw, x + dx * len, y + dy * len, x + dy * bw, y - dx * bw]);
    }
    l.disc(ink, x, y, size * 0.15);
  });
  l.grid(0.15, (x, y) => {
    if (rand() > 0.62) return;
    const size = 0.018 + rand() * 0.015;
    const ink = l.pick([0.25, 0.4, 0.35]);
    l.poly(ink, star(x, y, size, size * 0.42, 5, rand() * TAU));
  });
  l.grid(0.11, (x, y) => {
    if (rand() > 0.42) return;
    const size = 0.011 + rand() * 0.009;
    l.poly(rand() < 0.6 ? 1 : 2, star(x, y, size, size * 0.26, 4, (rand() - 0.5) * 0.4));
  });
  l.grid(0.05, (x, y) => {
    if (rand() < 0.3) l.disc(1, x, y, 0.0028 + rand() * 0.002);
  });
}

/**
 * Marigold ground; cranberry (0), cream (1), navy (2) spots. Cream spots sit
 * on a triangular lattice; cranberry and navy fill the two kinds of gap
 * between them, so three sizes interlock like a printed polka.
 */
function dots(l: Layout): void {
  const { rand, aspect } = l;
  const across = 0.23;
  const down = across * 0.866;
  const rows = Math.ceil(aspect / down) + 1;
  const cols = Math.ceil(1 / across) + 1;
  const wobble = () => (rand() - 0.5) * 0.012;
  for (let r = -1; r < rows; r++) {
    for (let c = -1; c < cols; c++) {
      const x = c * across + (r & 1 ? across / 2 : 0);
      const y = r * down;
      l.poly(1, blob(rand, x + wobble(), y + wobble(), 0.058 + rand() * 0.006, 0.045, 30));
      // Centre of the triangle pointing down from this spot, then of the one pointing up.
      l.poly(0, blob(rand, x + across / 2 + wobble(), y + down / 3 + wobble(), 0.03 + rand() * 0.005, 0.06, 24));
      l.poly(2, blob(rand, x + wobble(), y + (2 * down) / 3 + wobble(), 0.016 + rand() * 0.004, 0.06, 18));
    }
  }
}

/** Spruce ground; cream (0) branches, cranberry (1) berries, marigold (2) buds. */
function boughs(l: Layout): void {
  const { rand, aspect } = l;
  const across = 0.4;
  const down = 0.31;
  const rows = Math.ceil(aspect / down) + 1;
  const cols = Math.ceil(1 / across) + 1;
  for (let r = -1; r < rows; r++) {
    for (let c = -1; c < cols; c++) {
      const x = c * across + (r & 1 ? across / 2 : 0) + (rand() - 0.5) * 0.05;
      const y = r * down + (rand() - 0.5) * 0.05;
      const lean = ((r + c) & 1 ? 1 : -1) * (0.35 + rand() * 0.3);
      const len = 0.28 + rand() * 0.07;
      const ux = Math.sin(lean);
      const uy = -Math.cos(lean);
      const nx = -uy;
      const ny = ux;
      const bx = x - (ux * len) / 2;
      const by = y - (uy * len) / 2;
      const bow = (rand() - 0.5) * 0.024;
      const along = (t: number): [number, number] => {
        const b = bow * 4 * t * (1 - t);
        return [bx + ux * len * t + nx * b, by + uy * len * t + ny * b];
      };
      const stem: number[] = [];
      for (let i = 0; i <= 6; i++) stem.push(...along(i / 6));
      l.line(0, stem, 0.0072);
      for (let i = 0; i < 6; i++) {
        const t = 0.13 + i * 0.135;
        const [ax, ay] = along(t);
        const leaf = 0.076 * (1 - 0.5 * t) * (0.9 + rand() * 0.2);
        for (const side of [-1, 1]) {
          const a = 0.78;
          const dx = ux * Math.cos(a) + nx * side * Math.sin(a);
          const dy = uy * Math.cos(a) + ny * side * Math.sin(a);
          l.poly(rand() < 0.22 ? 2 : 0, almond(ax, ay, ax + dx * leaf, ay + dy * leaf, leaf * 0.3));
        }
      }
      const [tx, ty] = along(1);
      l.disc(2, tx, ty, 0.009);
      const side = rand() < 0.5 ? -1 : 1;
      const cx = bx + nx * side * 0.042 + ux * 0.035;
      const cy = by + ny * side * 0.042 + uy * 0.035;
      const berries = 3 + Math.floor(rand() * 3);
      for (let i = 0; i < berries; i++) {
        l.disc(1, cx + (rand() - 0.5) * 0.044, cy + (rand() - 0.5) * 0.044, 0.012 + rand() * 0.006);
      }
    }
  }
  l.grid(0.09, (x, y) => {
    if (rand() < 0.22) l.disc(2, x, y, 0.0042 + rand() * 0.0024);
  });
}

const PATTERNS: Record<PatternKind, (l: Layout) => void> = { confetti, stripes, stars, dots, boughs };

/**
 * Lays out a pattern. `aspect` is height / width of the paper; the same seed
 * gives the same motifs at any size because everything is in paper widths.
 */
export function layoutPattern(kind: PatternKind, seed: number, inkCount: number, aspect: number): PatternLayout {
  const l = new Layout(seed, aspect, inkCount);
  (PATTERNS[kind] ?? confetti)(l);
  const shifts: Shift[] = [];
  for (let i = 0; i < l.inks; i++) shifts.push(l.shift(0.003));
  return { prims: l.prims, shifts, groundShift: l.shift(0.002) };
}
