/**
 * The end of the unwrap: what is left of the paper splits along a few new
 * tears into large pieces, and each piece folds away over its outer edge,
 * the way wrapping paper falls off the sides of a box. Decorative, so it
 * uses Math.random. With reduced motion the paper simply fades.
 */
import { createSurface, releaseSurface, type Surface } from "./surface";
import { CORE, FINISH } from "./tuning";

const TAU = Math.PI * 2;
const SHADE = "#1b130b";

export interface FinishAnimation {
  /** Draws the frame for `now` (ms). Returns false once the paper is gone. */
  step(ctx: CanvasRenderingContext2D, now: number): boolean;
  release(): void;
}

export interface Shard {
  /** Closed outline in canvas pixels. */
  poly: number[];
  /** The two new torn edges bounding it (pixel polylines from the burst point out). */
  rays: [number[], number[]];
  /** The outer edge it folds over: two points on the paper's border. */
  hinge: [number, number, number, number];
  /** Seconds after the start before it moves, and how long it takes. */
  delay: number;
  duration: number;
}

/** Splits a w×h sheet into a handful of wedge-shaped pieces around a burst point. */
export function breakPaper(w: number, h: number, rand: () => number = Math.random): Shard[] {
  const [kMin, kMax] = FINISH.pieces;
  const count = kMin + Math.floor(rand() * (kMax - kMin + 1));
  const cx = w * (0.4 + 0.2 * rand());
  const cy = h * (0.38 + 0.24 * rand());
  const pad = 2;
  const x0 = -pad;
  const y0 = -pad;
  const x1 = w + pad;
  const y1 = h + pad;
  const start = rand() * TAU;
  const angles: number[] = [];
  for (let k = 0; k < count; k++) angles.push(start + ((k + 0.5 + (rand() - 0.5) * 0.5) / count) * TAU);
  const ends = angles.map((a) => toBorder(cx, cy, Math.cos(a), Math.sin(a), x0, y0, x1, y1));
  const rays = ends.map(([ex, ey]) => ragged(cx, cy, ex, ey, rand));
  const corners: [number, number][] = [
    [x1, y1],
    [x0, y1],
    [x0, y0],
    [x1, y0],
  ];
  const cornerAngles = corners.map(([x, y]) => {
    let a = Math.atan2(y - cy, x - cx);
    while (a < start) a += TAU;
    while (a >= start + TAU) a -= TAU;
    return a;
  });

  const shards: Shard[] = [];
  const span = FINISH.duration;
  for (let k = 0; k < count; k++) {
    const next = (k + 1) % count;
    const a0 = angles[k]!;
    const a1 = next === 0 ? angles[0]! + TAU : angles[next]!;
    const poly = [...rays[k]!];
    const between = corners
      .map((c, i) => ({ c, a: cornerAngles[i]! < a0 ? cornerAngles[i]! + TAU : cornerAngles[i]! }))
      .filter((e) => e.a > a0 && e.a < a1)
      .sort((p, q) => p.a - q.a);
    for (const e of between) poly.push(e.c[0], e.c[1]);
    const back = rays[next]!;
    for (let i = back.length - 2; i >= 2; i -= 2) poly.push(back[i]!, back[i + 1]!);
    const [ex0, ey0] = ends[k]!;
    const [ex1, ey1] = ends[next]!;
    const delay = rand() * 0.14;
    shards.push({
      poly,
      rays: [rays[k]!, back],
      hinge: [ex0, ey0, ex1, ey1],
      delay,
      duration: span - delay - 0.02,
    });
  }
  return shards;
}

/** Where a ray from (cx, cy) along (dx, dy) leaves the rectangle. */
function toBorder(cx: number, cy: number, dx: number, dy: number, x0: number, y0: number, x1: number, y1: number): [number, number] {
  const tx = dx > 1e-9 ? (x1 - cx) / dx : dx < -1e-9 ? (x0 - cx) / dx : Infinity;
  const ty = dy > 1e-9 ? (y1 - cy) / dy : dy < -1e-9 ? (y0 - cy) / dy : Infinity;
  const t = Math.min(tx, ty);
  return [cx + dx * t, cy + dy * t];
}

/** A torn line from a to b: midpoint displacement, calmer near the burst point. */
function ragged(ax: number, ay: number, bx: number, by: number, rand: () => number): number[] {
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let pts = [ax, ay, bx, by];
  let amp = 0.07 * len;
  for (let level = 0; level < 6; level++) {
    const out: number[] = [pts[0]!, pts[1]!];
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const px = pts[i]!;
      const py = pts[i + 1]!;
      const qx = pts[i + 2]!;
      const qy = pts[i + 3]!;
      const mx = (px + qx) / 2;
      const my = (py + qy) / 2;
      const dx = qx - px;
      const dy = qy - py;
      const sl = Math.hypot(dx, dy) || 1;
      const fromCentre = Math.min(1, Math.hypot(mx - ax, my - ay) / (0.25 * len));
      const off = (rand() - 0.5) * 2 * amp * fromCentre;
      out.push(mx - (dy / sl) * off, my + (dx / sl) * off, qx, qy);
    }
    pts = out;
    amp *= level < 2 ? 0.5 : 0.62;
  }
  return pts;
}

interface Piece {
  shard: Shard;
  sprite: Surface | null;
  bx: number;
  by: number;
  bw: number;
  bh: number;
  /** Unit normal from the hinge towards the piece. */
  mx: number;
  my: number;
}

/** The paper splits and the pieces fold away over the edges of the box. */
export class Shatter implements FinishAnimation {
  private readonly pieces: Piece[] = [];
  private readonly w: number;
  private readonly h: number;
  private start = -1;

  constructor(doc: Document | null, source: CanvasImageSource, w: number, h: number) {
    this.w = w;
    this.h = h;
    for (const shard of breakPaper(w, h)) {
      const p = shard.poly;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < p.length; i += 2) {
        minX = Math.min(minX, p[i]!);
        maxX = Math.max(maxX, p[i]!);
        minY = Math.min(minY, p[i + 1]!);
        maxY = Math.max(maxY, p[i + 1]!);
      }
      const bx = Math.max(0, Math.floor(minX));
      const by = Math.max(0, Math.floor(minY));
      const bw = Math.min(w, Math.ceil(maxX)) - bx;
      const bh = Math.min(h, Math.ceil(maxY)) - by;
      if (bw <= 0 || bh <= 0) continue;
      const sprite = createSurface(doc, bw, bh);
      if (sprite) paintShard(sprite.ctx, source, shard, bx, by, w);
      const [hx0, hy0, hx1, hy1] = shard.hinge;
      let mx = -(hy1 - hy0);
      let my = hx1 - hx0;
      const ml = Math.hypot(mx, my) || 1;
      mx /= ml;
      my /= ml;
      // Point the normal from the hinge into the piece.
      const ox = p[0]! - hx0;
      const oy = p[1]! - hy0;
      if (ox * mx + oy * my < 0) {
        mx = -mx;
        my = -my;
      }
      this.pieces.push({ shard, sprite, bx, by, bw, bh, mx, my });
    }
  }

  /** Points along the new tears and a velocity, for a burst of scraps. */
  scrapSeeds(count: number): [number, number, number, number][] {
    const out: [number, number, number, number][] = [];
    for (let i = 0; i < count && this.pieces.length > 0; i++) {
      const piece = this.pieces[Math.floor(Math.random() * this.pieces.length)]!;
      const ray = piece.shard.rays[0];
      const j = 2 * Math.floor(Math.random() * (ray.length / 2));
      const x = ray[j]!;
      const y = ray[j + 1]!;
      if (x < 0 || y < 0 || x > this.w || y > this.h) continue;
      const a = Math.random() * TAU;
      const v = (0.15 + Math.random() * 0.3) * this.w;
      out.push([x, y, Math.cos(a) * v, Math.sin(a) * v - 0.25 * this.w]);
    }
    return out;
  }

  step(ctx: CanvasRenderingContext2D, now: number): boolean {
    if (this.start < 0) this.start = now;
    const t = (now - this.start) / 1000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, this.w, this.h);
    let running = false;
    for (const p of this.pieces) {
      const { shard } = p;
      const u = Math.min(1, Math.max(0, (t - shard.delay) / shard.duration));
      if (u < 1) running = true;
      const fade = u < 0.5 ? 1 : 1 - ((u - 0.5) / 0.5) ** 1.6;
      if (fade <= 0.005 || !p.sprite) continue;
      // Falling: slow to start, then quick.
      const e = u ** 1.7;
      const fold = FINISH.fold * e;
      const k = Math.cos(fold) - 1;
      // Squash towards the hinge along the normal: L = I + (cos φ − 1) m mᵀ.
      const a = 1 + k * p.mx * p.mx;
      const b = k * p.mx * p.my;
      const d = 1 + k * p.my * p.my;
      const [hx, hy] = shard.hinge;
      const driftX = -p.mx * 0.02 * this.w * e;
      const driftY = -p.my * 0.02 * this.w * e + 0.05 * this.h * e;
      const tx = hx - (a * hx + b * hy) + driftX;
      const ty = hy - (b * hx + d * hy) + driftY;
      ctx.setTransform(a, b, b, d, tx, ty);
      ctx.globalAlpha = fade;
      ctx.drawImage(p.sprite.canvas, 0, 0, p.bw, p.bh, p.bx, p.by, p.bw, p.bh);
      const shade = 0.5 * Math.sin(fold);
      if (shade > 0.01) {
        ctx.save();
        tracePoly(ctx, shard.poly);
        ctx.clip();
        ctx.globalCompositeOperation = "source-atop";
        ctx.globalAlpha = fade * shade;
        ctx.fillStyle = SHADE;
        ctx.fillRect(p.bx, p.by, p.bw, p.bh);
        ctx.restore();
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    return running;
  }

  release(): void {
    for (const p of this.pieces) {
      releaseSurface(p.sprite);
      p.sprite = null;
    }
    this.pieces.length = 0;
  }
}

function tracePoly(ctx: CanvasRenderingContext2D, p: readonly number[]): void {
  ctx.beginPath();
  ctx.moveTo(p[0]!, p[1]!);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
  ctx.closePath();
}

/** The piece's paper, with a fresh white torn rim along its two new edges. */
function paintShard(c: CanvasRenderingContext2D, source: CanvasImageSource, shard: Shard, bx: number, by: number, w: number): void {
  c.save();
  c.translate(-bx, -by);
  tracePoly(c, shard.poly);
  c.clip();
  c.drawImage(source, 0, 0);
  c.globalCompositeOperation = "source-atop";
  c.lineJoin = "round";
  c.lineCap = "round";
  // Centred strokes clipped to the piece: each side of a new tear shows half.
  for (const [width, alpha] of [
    [0.011, 0.45],
    [0.0045, 1],
  ] as const) {
    c.globalAlpha = alpha;
    c.strokeStyle = CORE;
    c.lineWidth = width * w;
    for (const ray of shard.rays) {
      c.beginPath();
      c.moveTo(ray[0]!, ray[1]!);
      for (let i = 2; i < ray.length; i += 2) c.lineTo(ray[i]!, ray[i + 1]!);
      c.stroke();
    }
  }
  c.restore();
}

/** Reduced motion: the paper just fades away. */
export class Fade implements FinishAnimation {
  private readonly snapshot: Surface | null;
  private readonly w: number;
  private readonly h: number;
  private start = -1;

  constructor(doc: Document | null, source: CanvasImageSource, w: number, h: number) {
    this.w = w;
    this.h = h;
    this.snapshot = createSurface(doc, w, h);
    this.snapshot?.ctx.drawImage(source, 0, 0);
  }

  step(ctx: CanvasRenderingContext2D, now: number): boolean {
    if (this.start < 0) this.start = now;
    const t = Math.min(1, (now - this.start) / 1000 / FINISH.fade);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, this.w, this.h);
    if (this.snapshot && t < 1) {
      ctx.globalAlpha = 1 - t;
      ctx.drawImage(this.snapshot.canvas, 0, 0);
      ctx.globalAlpha = 1;
    }
    return t < 1;
  }

  release(): void {
    releaseSurface(this.snapshot);
  }
}
