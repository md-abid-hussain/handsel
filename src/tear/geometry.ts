/**
 * Tear geometry: stroke points in, ragged torn-paper outlines out.
 * Pure maths in normalised space, no DOM, so it runs (and is tested) in Node.
 *
 * How a stroke becomes a tear
 * - Points are first mapped to an isotropic space (x, y * aspect) so a tear
 *   looks the same going across or down the paper.
 * - The first point is a puncture: a small ragged hole with a few radial cracks.
 * - Each later point adds one piece: the strip from the previous point to this
 *   one, plus a tapering crack that runs on ahead in the direction of travel.
 *   The next piece covers that crack, so the live end of a tear always narrows
 *   to a point, and the finished stroke narrows at both ends (the start ramps
 *   up from the puncture), without the engine ever needing to know when a
 *   stroke ended — watchers are never told.
 * - Every edge offset is a function of arc length along the stroke, seeded by
 *   hash(seed, strokeId, sub-stroke, channel). Arc length depends only on the
 *   points, never on how they were batched, so a piece's outline is the same
 *   on every device and for every split of the input.
 * - Each side's raggedness is its own piecewise-linear lattice noise at a few
 *   octaves whose wavelengths are whole multiples of the sample step, so
 *   sampling on the lattice reproduces the zigzag exactly. The white rim and
 *   the loose fibres hang off the same arc-length lattice.
 */
import { hash } from "../../shared/rng";
import { hash2, smoothNoise, smoothstep, zigzag } from "./noise";
import { Outline } from "./outline";
import { LIGHT, TEAR } from "./tuning";

export interface TearPiece {
  /** 0 for the puncture that starts a (sub)stroke, then 1, 2, … per segment. */
  index: number;
  /** Closed polygon to cut out of the paper. */
  hole: Outline;
  /** Closed polygons for the warm-white rim: the solid core and the half-peeled feather. */
  rimSolid: Outline;
  rimFeather: Outline;
  /** Open polylines along the cut edge, one per side of the strip. */
  edgeA: Outline;
  edgeB: Outline;
  /** How much each side's cut face turns away from the light, 0 to 1. */
  shadeA: number;
  shadeB: number;
  /** Loose fibres into the hole: triples of points (root, control, tip). */
  fibres: Outline;
  /** Hairs on the outer edge of the rim: pairs of points (root, tip). */
  tufts: Outline;
  /** End of the segment, or the puncture centre, normalised. */
  x: number;
  y: number;
  /** Length of the new segment in paper widths; 0 for a puncture. */
  distance: number;
  /** Arc length along the (sub)stroke at the end of this piece, in paper widths. */
  arc: number;
  /** Which sub-stroke (0, 1, …) this piece belongs to; a jump starts a new one. */
  sub: number;
  /** Direction of travel (isotropic space, unit length) and strip half-width at the end. */
  dirX: number;
  dirY: number;
  halfWidth: number;
}

// Noise channels, one per independent random quantity.
const OCTAVES = TEAR.jag.length;
const CH_WIDTH = 0;
const CH_JAG_A = 1; // one channel per octave
const CH_JAG_B = CH_JAG_A + OCTAVES;
const CH_RIM_A = CH_JAG_B + OCTAVES;
const CH_RIM_B = CH_RIM_A + 1;
const CH_FEATHER_A = CH_RIM_A + 2;
const CH_FEATHER_B = CH_RIM_A + 3;
const CH_SOLID_A = CH_RIM_A + 4;
const CH_SOLID_B = CH_RIM_A + 5;
const CH_FIBRE_A = CH_RIM_A + 6;
const CH_FIBRE_B = CH_RIM_A + 7;
const CH_TUFT_A = CH_RIM_A + 8;
const CH_TUFT_B = CH_RIM_A + 9;
const CH_TIP = CH_RIM_A + 10;
const CH_BIAS = CH_RIM_A + 11;
const CH_PUNCTURE = CH_RIM_A + 12;
const CHANNELS = CH_RIM_A + 13;

/** Vertices around a puncture. */
const RING = 32;
// Unit circle by rotation with literal constants, so it is bit-identical on every JS engine.
const RING_DIRS = (() => {
  const c = 0.9807852804032304; // cos(2π/32)
  const s = 0.19509032201612825; // sin(2π/32)
  const out = new Float64Array(RING * 2);
  let x = 1;
  let y = 0;
  for (let i = 0; i < RING; i++) {
    out[i * 2] = x;
    out[i * 2 + 1] = y;
    const nx = x * c - y * s;
    y = x * s + y * c;
    x = nx;
  }
  return out;
})();

/**
 * Incrementally turns one stroke's points into tear pieces. Feed points in
 * order with push(); each call emits zero or one piece. The emitted piece and
 * its outlines are reused by the next call: copy anything you keep.
 */
export class TearBuilder {
  readonly piece: TearPiece;

  private readonly base: number;
  private readonly aspect: number;
  private readonly inv: number;
  private readonly ch = new Float64Array(CHANNELS);
  private readonly bias = [0, 0];
  private sub = -1;
  private count = 0;
  // Previous point (a) and current end point (b), isotropic space.
  private ax = 0;
  private ay = 0;
  private bx = 0;
  private by = 0;
  /** Arc length at b. */
  private arc = 0;
  /** Smoothed speed factor at b, 0 (slow) to 1 (fast). */
  private speed = 0;
  /** Normal of the previous segment, for the join wedge. */
  private pnx = 0;
  private pny = 0;
  // Far side of each closed outline, collected forwards and appended reversed.
  private readonly backHole = new Outline();
  private readonly backSolid = new Outline();
  private readonly backFeather = new Outline();
  private readonly crack = new Float64Array(RING);

  constructor(seed: number, strokeId: number, aspect: number = TEAR.aspect) {
    this.base = hash(seed, strokeId);
    this.aspect = aspect;
    this.inv = 1 / aspect;
    this.piece = {
      index: 0,
      hole: new Outline(),
      rimSolid: new Outline(),
      rimFeather: new Outline(),
      edgeA: new Outline(),
      edgeB: new Outline(),
      shadeA: 0,
      shadeB: 0,
      fibres: new Outline(),
      tufts: new Outline(),
      x: 0,
      y: 0,
      distance: 0,
      arc: 0,
      sub: 0,
      dirX: 1,
      dirY: 0,
      halfWidth: 0,
    };
  }

  /** Appends one normalised point; calls `emit` with the new piece, if any. */
  push(x: number, y: number, emit: (piece: TearPiece) => void): void {
    const ix = x;
    const iy = y * this.aspect;
    if (this.count === 0) {
      this.begin(ix, iy);
      emit(this.piece);
      return;
    }
    const dx = ix - this.bx;
    const dy = iy - this.by;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < TEAR.minStep) return;
    if (len > TEAR.splitJump) {
      // Not a real drag (input never jumps this far): start a fresh puncture.
      this.begin(ix, iy);
    } else {
      this.segment(ix, iy, dx, dy, len);
    }
    emit(this.piece);
  }

  // ---------------------------------------------------------------- profile

  private half(s: number, f: number): number {
    const ramp = TEAR.startFactor + (1 - TEAR.startFactor) * smoothstep(0, TEAR.startRamp, s);
    const wobble = 1 + TEAR.widthWobble * smoothNoise(this.ch[CH_WIDTH]!, s / TEAR.widthWavelength);
    return TEAR.halfWidth * wobble * (1 + TEAR.speedWiden * f) * ramp;
  }

  /** Signed roughness of one side at arc length s. */
  private jag(side: number, s: number): number {
    const c = side === 0 ? CH_JAG_A : CH_JAG_B;
    const x = s / TEAR.step;
    let v = 0;
    for (let o = 0; o < TEAR.jag.length; o++) {
      const oct = TEAR.jag[o]!;
      v += oct[1] * zigzag(this.ch[c + o]!, x / oct[0]);
    }
    return v;
  }

  /** Distance from the centre line to the cut edge. */
  private edge(side: number, s: number, h: number): number {
    const scale = Math.min(1, 0.4 + (0.6 * h) / TEAR.halfWidth);
    return Math.max(TEAR.minEdge * h, h + this.jag(side, s) * scale);
  }

  /** Width of the white rim beyond the cut edge: patchy, wider on one side. */
  private rim(side: number, s: number): number {
    const n = smoothNoise(this.ch[side === 0 ? CH_RIM_A : CH_RIM_B]!, s / TEAR.rimWavelength);
    const t = Math.min(1, Math.max(0, 0.3 + 1.05 * n + this.bias[side]!));
    return TEAR.rimMin + (TEAR.rimMax - TEAR.rimMin) * t * t;
  }

  private solid(side: number, s: number, rim: number): number {
    const z = zigzag(this.ch[side === 0 ? CH_SOLID_A : CH_SOLID_B]!, s / TEAR.step);
    return Math.max(TEAR.rimMin * 0.7, rim * (0.45 + 0.2 * z));
  }

  private feather(side: number, s: number, rim: number, solid: number): number {
    const z = zigzag(this.ch[side === 0 ? CH_FEATHER_A : CH_FEATHER_B]!, s / TEAR.step);
    return Math.max(solid + 0.0003, rim * (0.78 + 0.4 * z) + 0.0007 * (z + 1));
  }

  // ---------------------------------------------------------------- pieces

  private reset(): TearPiece {
    const p = this.piece;
    p.hole.clear();
    p.rimSolid.clear();
    p.rimFeather.clear();
    p.edgeA.clear();
    p.edgeB.clear();
    p.fibres.clear();
    p.tufts.clear();
    this.backHole.clear();
    this.backSolid.clear();
    this.backFeather.clear();
    return p;
  }

  private put(o: Outline, x: number, y: number): void {
    o.push(x, y * this.inv);
  }

  /**
   * One cross-section of the strip: centre (cx, cy), unit normal (nx, ny),
   * and a scale for the crack tip. Side A goes on the near outlines, side B
   * on the far ones (appended reversed later).
   */
  private section(cx: number, cy: number, nx: number, ny: number, s: number, h: number, taper: number): void {
    const p = this.piece;
    const jagTaper = Math.sqrt(taper);
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? 1 : -1;
      const full = this.edge(side, s, h);
      // Jags shrink more slowly than the width so the crack tip stays ragged.
      const o = Math.max(0, h * taper + (full - h) * jagTaper);
      const rim = this.rim(side, s);
      const solid = this.solid(side, s, rim);
      const so = o + solid * taper;
      const fo = o + this.feather(side, s, rim, solid) * taper;
      const ox = nx * sign;
      const oy = ny * sign;
      if (side === 0) {
        this.put(p.hole, cx + ox * o, cy + oy * o);
        this.put(p.rimSolid, cx + ox * so, cy + oy * so);
        this.put(p.rimFeather, cx + ox * fo, cy + oy * fo);
        this.put(p.edgeA, cx + ox * o, cy + oy * o);
      } else {
        this.put(this.backHole, cx + ox * o, cy + oy * o);
        this.put(this.backSolid, cx + ox * so, cy + oy * so);
        this.put(this.backFeather, cx + ox * fo, cy + oy * fo);
        this.put(p.edgeB, cx + ox * o, cy + oy * o);
      }
    }
  }

  private closeOutlines(tipX: number, tipY: number): void {
    const p = this.piece;
    this.put(p.hole, tipX, tipY);
    this.put(p.rimSolid, tipX, tipY);
    this.put(p.rimFeather, tipX, tipY);
    this.put(p.edgeA, tipX, tipY);
    this.put(p.edgeB, tipX, tipY);
    p.hole.appendReversed(this.backHole);
    p.rimSolid.appendReversed(this.backSolid);
    p.rimFeather.appendReversed(this.backFeather);
  }

  /** Loose fibre rooted on one side's cut edge, pointing into the hole. */
  private fibre(bits: number, cx: number, cy: number, nx: number, ny: number, o: number, scale: number): void {
    const [lo, hi] = TEAR.fibreLength;
    const r = ((bits >>> 16) & 255) / 255;
    const len = (lo + (hi - lo) * r * r) * scale;
    const spread = (((bits >>> 8) & 255) / 255 - 0.5) * 1.6;
    // Inward direction (-n) leaning along the edge (t = n rotated a quarter turn).
    let dx = -nx - ny * spread;
    let dy = -ny + nx * spread;
    const dl = Math.sqrt(dx * dx + dy * dy);
    dx /= dl;
    dy /= dl;
    const curl = ((bits >>> 24) / 255 - 0.5) * 0.6 * len;
    const rx = cx + nx * (o + 0.0005);
    const ry = cy + ny * (o + 0.0005);
    const f = this.piece.fibres;
    this.put(f, rx, ry);
    this.put(f, rx + dx * len * 0.55 - dy * curl, ry + dy * len * 0.55 + dx * curl);
    this.put(f, rx + dx * len, ry + dy * len);
  }

  /** Short hair from the rim's outer edge out into the print. */
  private tuft(bits: number, cx: number, cy: number, nx: number, ny: number, o: number, scale: number): void {
    const [lo, hi] = TEAR.tuftLength;
    const len = (lo + (hi - lo) * (((bits >>> 16) & 255) / 255)) * scale;
    const spread = (((bits >>> 8) & 255) / 255 - 0.5) * 1.2;
    let dx = nx - ny * spread;
    let dy = ny + nx * spread;
    const dl = Math.sqrt(dx * dx + dy * dy);
    dx /= dl;
    dy /= dl;
    const t = this.piece.tufts;
    this.put(t, cx + nx * o, cy + ny * o);
    this.put(t, cx + nx * o + dx * len, cy + ny * o + dy * len);
  }

  /**
   * Fibres and tufts whose lattice positions fall in arc range [s0, s1) of a
   * run starting at (x0, y0) with direction (ux, uy). Each lattice cell
   * belongs to exactly one range, so splitting the input never doubles or
   * drops a fibre. With tipLength > 0 the run is a crack tip (tapering, bent).
   */
  private hairs(
    s0: number,
    s1: number,
    x0: number,
    y0: number,
    ux: number,
    uy: number,
    h0: number,
    h1: number,
    tipLength: number,
    bend: number,
  ): void {
    const sStart = s0;
    const nx = -uy;
    const ny = ux;
    for (let pass = 0; pass < 2; pass++) {
      const fibre = pass === 0;
      const spacing = fibre ? TEAR.fibreSpacing : TEAR.tuftSpacing;
      const density = fibre ? TEAR.fibreDensity : TEAR.tuftDensity;
      for (let side = 0; side < 2; side++) {
        const chan = this.ch[fibre ? (side === 0 ? CH_FIBRE_A : CH_FIBRE_B) : side === 0 ? CH_TUFT_A : CH_TUFT_B]!;
        const sign = side === 0 ? 1 : -1;
        const k1 = Math.floor(s1 / spacing);
        for (let k = Math.floor(s0 / spacing); k <= k1; k++) {
          const bits = hash2(chan, k);
          if ((bits & 255) / 256 >= density) continue;
          const s = (k + 0.15 + 0.7 * (((bits >>> 4) & 15) / 15)) * spacing;
          if (s < s0 || s >= s1) continue;
          const t = s - sStart;
          const u = tipLength > 0 ? t / tipLength : 0;
          const taper = tipLength > 0 ? Math.pow(Math.max(0, 1 - u), TEAR.tipPower) : 1;
          if (taper < 0.15) continue;
          const h = tipLength > 0 ? h1 : h0 + (h1 - h0) * (s1 > s0 ? (s - s0) / (s1 - s0) : 0);
          const full = this.edge(side, s, h);
          const o = Math.max(0, h * taper + (full - h) * Math.sqrt(taper));
          const b = bend * u * u;
          const cx = x0 + ux * t + nx * b;
          const cy = y0 + uy * t + ny * b;
          const scale = Math.min(1.2, Math.max(0.5, h / TEAR.halfWidth)) * (0.4 + 0.6 * taper);
          if (fibre) {
            this.fibre(bits, cx, cy, nx * sign, ny * sign, o, scale);
          } else {
            const rim = this.rim(side, s);
            const fo = o + this.feather(side, s, rim, this.solid(side, s, rim)) * taper;
            this.tuft(bits, cx, cy, nx * sign, ny * sign, fo, scale);
          }
        }
      }
    }
  }

  /** Starts a (sub)stroke with a ragged puncture at (x, y). */
  private begin(x: number, y: number): void {
    this.sub++;
    const seed = hash2(this.base, this.sub);
    for (let c = 0; c < CHANNELS; c++) this.ch[c] = hash2(seed, c);
    this.bias[0] = (hash2(this.ch[CH_BIAS]!, 0) / 4294967296 - 0.5) * 0.7;
    this.bias[1] = (hash2(this.ch[CH_BIAS]!, 1) / 4294967296 - 0.5) * 0.7;
    this.count = 1;
    this.ax = this.bx = x;
    this.ay = this.by = y;
    this.arc = 0;
    this.speed = 0;

    const p = this.reset();
    const h = this.half(0, 0);
    const pitch = (2 * Math.PI * h) / RING;
    // A poke splits the paper in a few short radial cracks.
    const pc = this.ch[CH_PUNCTURE]!;
    const [cMin, cMax] = TEAR.punctureCracks;
    const cracks = cMin + (hash2(pc, 0) % (cMax - cMin + 1));
    const crack = this.crack;
    crack.fill(0);
    for (let k = 0; k < cracks; k++) {
      const bits = hash2(pc, k + 1);
      const at = bits % RING;
      const [lo, hi] = TEAR.crackLength;
      const len = h * (lo + ((hi - lo) * ((bits >>> 8) & 255)) / 255);
      for (let d = -2; d <= 2; d++) {
        const j = (at + d + RING) % RING;
        const fall = 1 - Math.abs(d) / 2.5;
        crack[j] = Math.max(crack[j]!, len * fall * fall);
      }
    }
    for (let j = 0; j < RING; j++) {
      const ux = RING_DIRS[j * 2]!;
      const uy = RING_DIRS[j * 2 + 1]!;
      const s = j * pitch;
      const o = this.edge(0, s + 1, h) * 0.85 + crack[j]!;
      const rim = this.rim(0, s);
      const so = o + this.solid(0, s, rim);
      const fo = o + this.feather(0, s, rim, so - o);
      this.put(p.hole, x + ux * o, y + uy * o);
      this.put(p.rimSolid, x + ux * so, y + uy * so);
      this.put(p.rimFeather, x + ux * fo, y + uy * fo);
      // Negative lattice indices: never used by segment hairs, so uncorrelated.
      const fb = hash2(this.ch[CH_FIBRE_A]!, -1 - j);
      if ((fb & 255) / 256 < TEAR.fibreDensity) this.fibre(fb, x, y, ux, uy, o, 0.7);
      const tb = hash2(this.ch[CH_TUFT_A]!, -1 - j);
      if ((tb & 255) / 256 < TEAR.tuftDensity) this.tuft(tb, x, y, ux, uy, fo, 0.8);
    }
    // Edge lines: the arc whose cut face turns away from the light (B), and
    // the rest (A), each one unbroken polyline.
    let start = 0;
    while (start < RING && this.faces(start)) start++;
    while (start < RING && !this.faces(start)) start++;
    for (let i = 0; i < RING; i++) {
      const j = (start + i) % RING;
      const next = (j + 1) % RING;
      const facing = this.faces(j);
      const target = facing ? p.edgeB : p.edgeA;
      target.push(p.hole.x(j), p.hole.y(j));
      // Bridge into the other arc so neither line leaves a gap.
      if (facing !== this.faces(next)) target.push(p.hole.x(next), p.hole.y(next));
    }
    p.shadeA = 0;
    p.shadeB = 0.8;
    p.index = 0;
    p.x = x;
    p.y = y * this.inv;
    p.distance = 0;
    p.arc = 0;
    p.sub = this.sub;
    p.dirX = 1;
    p.dirY = 0;
    p.halfWidth = h;
  }

  /** True if ring vertex j's cut face turns away from the light. */
  private faces(j: number): boolean {
    return RING_DIRS[j * 2]! * LIGHT.x + RING_DIRS[j * 2 + 1]! * LIGHT.y > 0;
  }

  /** Adds the strip from the current end point to (x, y), plus its crack tip. */
  private segment(x: number, y: number, dx: number, dy: number, len: number): void {
    const p = this.reset();
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const s0 = this.arc;
    const s1 = s0 + len;
    const f0 = this.speed;
    const [slow, fast] = TEAR.speedSpacing;
    const f1 = f0 + (smoothstep(slow, fast, len) - f0) * TEAR.speedFollow;

    // The crack runs on along the average of the last two segments.
    let tx = ux;
    let ty = uy;
    if (this.count >= 2) {
      const ex = x - this.ax;
      const ey = y - this.ay;
      const el = Math.sqrt(ex * ex + ey * ey);
      if (el > 1e-9 && (ex * ux + ey * uy) / el > 0.2) {
        tx = ex / el;
        ty = ey / el;
      }
    }
    const tnx = -ty;
    const tny = tx;

    const h0 = this.half(s0, f0);
    const h1 = this.half(s1, f1);

    // Join wedge: the same cross-section along the previous normal, so the
    // outside of a bend has no notch.
    if (this.count >= 2) this.section(this.bx, this.by, this.pnx, this.pny, s0, h0, 1);

    // Body, sampled at s0, every lattice step inside, and s1.
    const step = TEAR.step;
    this.section(this.bx, this.by, nx, ny, s0, h0, 1);
    for (let k = Math.floor(s0 / step) + 1; k * step < s1 - 1e-12; k++) {
      const s = k * step;
      const t = s - s0;
      this.section(this.bx + ux * t, this.by + uy * t, nx, ny, s, h0 + ((h1 - h0) * t) / len, 1);
    }
    this.section(x, y, nx, ny, s1, h1, 1);

    // Crack tip, bending a little to one side.
    const tipLength = TEAR.tipLength * h1;
    const bend = (hash2(this.ch[CH_TIP]!, this.count) / 4294967296 - 0.5) * 2 * TEAR.tipBend * h1;
    this.section(x, y, tnx, tny, s1, h1, 1);
    for (let k = Math.floor(s1 / step) + 1; k * step < s1 + tipLength - 1e-12; k++) {
      const t = k * step - s1;
      const u = t / tipLength;
      const taper = Math.pow(1 - u, TEAR.tipPower);
      const b = bend * u * u;
      this.section(x + tx * t + tnx * b, y + ty * t + tny * b, tnx, tny, k * step, h1, taper);
    }
    this.closeOutlines(x + tx * tipLength + tnx * bend, y + ty * tipLength + tny * bend);

    this.hairs(s0, s1, this.bx, this.by, ux, uy, h0, h1, 0, 0);
    this.hairs(s1, s1 + tipLength, x, y, tx, ty, h1, h1, tipLength, bend);

    const lx = LIGHT.x * nx + LIGHT.y * ny;
    p.shadeA = Math.max(0, lx);
    p.shadeB = Math.max(0, -lx);
    p.index = this.count;
    p.x = x;
    p.y = y * this.inv;
    p.distance = len;
    p.arc = s1;
    p.sub = this.sub;
    p.dirX = ux;
    p.dirY = uy;
    p.halfWidth = h1;

    this.ax = this.bx;
    this.ay = this.by;
    this.bx = x;
    this.by = y;
    this.arc = s1;
    this.speed = f1;
    this.pnx = nx;
    this.pny = ny;
    this.count++;
  }
}

/** Plain-array snapshot of a piece, for tests and offline tools. */
export interface PieceSnapshot {
  index: number;
  hole: number[];
  rimSolid: number[];
  rimFeather: number[];
  edgeA: number[];
  edgeB: number[];
  fibres: number[];
  tufts: number[];
  x: number;
  y: number;
  distance: number;
}

export function snapshotPiece(p: TearPiece): PieceSnapshot {
  return {
    index: p.index,
    hole: p.hole.toArray(),
    rimSolid: p.rimSolid.toArray(),
    rimFeather: p.rimFeather.toArray(),
    edgeA: p.edgeA.toArray(),
    edgeB: p.edgeB.toArray(),
    fibres: p.fibres.toArray(),
    tufts: p.tufts.toArray(),
    x: p.x,
    y: p.y,
    distance: p.distance,
  };
}

/**
 * The whole torn shape of one stroke: every piece, in order. `pts` is flat
 * [x0, y0, x1, y1, ...], normalised. Pure; used by tests and tools.
 */
export function tearStroke(seed: number, strokeId: number, pts: readonly number[], aspect: number = TEAR.aspect): PieceSnapshot[] {
  const builder = new TearBuilder(seed, strokeId, aspect);
  const out: PieceSnapshot[] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) {
    builder.push(pts[i]!, pts[i + 1]!, (piece) => out.push(snapshotPiece(piece)));
  }
  return out;
}
