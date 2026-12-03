/**
 * The tear engine: owns the paper canvas, turns stroke points into torn
 * holes, keeps a normalised stroke log so any size can be rebuilt exactly,
 * and runs the scraps and the final fall-away.
 */
import type { PaperStyle, TearEngine, TearEngineOptions, TearInfo } from "./contract";
import { CoverageGrid, TornMask } from "./coverage";
import { drawPaper } from "./draw-paper";
import { Fade, Shatter, type FinishAnimation } from "./finish";
import { TearBuilder, type TearPiece } from "./geometry";
import { paintPiece } from "./render-piece";
import { Scraps } from "./scraps";
import { backingSize, createSurface, releaseSurface, type Surface } from "./surface";
import { FIBRE_GRID, FINISH, SCRAPS, TEAR } from "./tuning";

interface Stroke {
  /** 1, 2, 3… in order of first appearance; with the sub-stroke it keys the torn mask. */
  serial: number;
  builder: TearBuilder;
  /** Every point received for this stroke, normalised and clamped, in order. */
  pts: number[];
  /** Arrival time of the last live batch (ms), or -1: used for speed only. */
  lastAt: number;
  /** Torn length still to go before the next scrap peels off. */
  untilScrap: number;
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function scrapGap(): number {
  const [lo, hi] = SCRAPS.gap;
  return lo + Math.random() * (hi - lo);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clock(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

class Engine implements TearEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly doc: Document | null;
  private readonly view: (Window & typeof globalThis) | null;
  private readonly motion: MediaQueryList | null;
  private readonly scraps: Scraps | null;
  private readonly onProgress: ((fraction: number) => void) | undefined;
  private readonly onTear: ((info: TearInfo) => void) | undefined;
  private style: PaperStyle;

  /** Backing-store size in device pixels; 0 until the canvas has a size. */
  private w = 0;
  private h = 0;
  private pattern: Surface | null = null;

  private readonly strokes = new Map<number, Stroke>();
  /** Arrival order across strokes as [strokeId, pointCount] runs, for exact replay. */
  private readonly order: number[] = [];
  private readonly grid = new CoverageGrid();
  /** Part of the picture state: rebuilt along with the paper on every redraw. */
  private readonly mask = new TornMask(FIBRE_GRID);
  private fraction = 0;

  // Context for the piece callback during one addPoints call.
  private batchStroke: Stroke | null = null;
  private batchSilent = false;
  private batchSpeed = 0;
  private replaying = false;

  private frame = 0;
  private lastTick = 0;
  private finishing: FinishAnimation | null = null;
  private finished = false;
  private finishPromise: Promise<void> | null = null;
  private finishResolve: (() => void) | null = null;
  private pendingResize = false;
  private destroyed = false;

  constructor(options: TearEngineOptions) {
    this.canvas = options.canvas;
    this.ctx = options.canvas.getContext("2d");
    this.doc = options.canvas.ownerDocument ?? null;
    this.view = this.doc?.defaultView ?? null;
    this.motion = typeof this.view?.matchMedia === "function" ? this.view.matchMedia(REDUCED_MOTION) : null;
    this.scraps = options.scrapsCanvas ? new Scraps(this.doc, options.scrapsCanvas) : null;
    this.onProgress = options.onProgress;
    this.onTear = options.onTear;
    this.style = options.style;
    this.resize();
  }

  get progress(): number {
    return this.fraction;
  }

  resize(): void {
    if (this.destroyed) return;
    if (this.finishing) {
      // The falling pieces are in the old pixel space; resize when they are gone.
      this.pendingResize = true;
      return;
    }
    if (!this.measure() && (this.pattern || this.finished)) return;
    if (this.finished) {
      // Nothing left to show; print again only if the paper is reset.
      releaseSurface(this.pattern);
      this.pattern = null;
      return;
    }
    this.printPattern();
    this.redraw();
  }

  addPoints(strokeId: number, pts: readonly number[], silent = false): void {
    if (this.destroyed || this.finished || this.finishing) return;
    const count = pts.length >> 1;
    if (count === 0) return;
    let stroke = this.strokes.get(strokeId);
    if (!stroke) {
      stroke = {
        serial: this.strokes.size + 1,
        builder: new TearBuilder(this.style.seed, strokeId),
        pts: [],
        lastAt: -1,
        untilScrap: scrapGap(),
      };
      this.strokes.set(strokeId, stroke);
    }

    let speed = 0;
    if (!silent) {
      const now = clock();
      if (stroke.lastAt >= 0 && stroke.pts.length >= 2) {
        speed = this.batchLength(stroke.pts, pts) / Math.max(1 / 240, (now - stroke.lastAt) / 1000);
      }
      stroke.lastAt = now;
    }

    const before = this.grid.count;
    this.batchStroke = stroke;
    this.batchSilent = silent;
    this.batchSpeed = speed;
    let accepted = 0;
    for (let i = 0; i < count; i++) {
      const x = pts[i * 2]!;
      const y = pts[i * 2 + 1]!;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const cx = clamp01(x);
      const cy = clamp01(y);
      stroke.pts.push(cx, cy);
      accepted++;
      stroke.builder.push(cx, cy, this.onPiece);
    }
    this.batchStroke = null;
    if (accepted > 0) {
      const n = this.order.length;
      if (n >= 2 && this.order[n - 2] === strokeId) this.order[n - 1] = this.order[n - 1]! + accepted;
      else this.order.push(strokeId, accepted);
    }
    if (this.grid.count !== before) this.setProgress(this.grid.fraction);
  }

  endStroke(strokeId: number): void {
    // The torn shape never depends on the end (watchers are never told), so
    // this only forgets the timing used for speed.
    const stroke = this.strokes.get(strokeId);
    if (stroke) stroke.lastAt = -1;
  }

  finish(): Promise<void> {
    if (this.finishPromise) return this.finishPromise;
    this.finishPromise = new Promise<void>((resolve) => {
      this.finishResolve = resolve;
    });
    if (this.destroyed || this.finished || !this.ctx || !this.pattern || !this.view) {
      this.completeFinish();
      return this.finishPromise;
    }
    if (this.reducedMotion()) {
      this.finishing = new Fade(this.doc, this.canvas, this.w, this.h);
    } else {
      const shatter = new Shatter(this.doc, this.canvas, this.w, this.h);
      this.finishing = shatter;
      if (this.scraps) {
        for (const [x, y, vx, vy] of shatter.scrapSeeds(FINISH.scraps)) {
          this.scraps.spawn(this.pattern.canvas, x, y, vx, vy);
        }
      }
    }
    this.ensureLoop();
    return this.finishPromise;
  }

  reset(style?: PaperStyle): void {
    if (this.destroyed) return;
    this.stopFinish();
    this.finished = false;
    this.finishPromise = null;
    const restyle = style !== undefined && style !== this.style;
    if (style) this.style = style;
    this.strokes.clear();
    this.order.length = 0;
    this.grid.clear();
    this.mask.clear();
    this.scraps?.clear();
    // Pick up any size change that arrived while the paper was falling away.
    this.pendingResize = false;
    const resized = this.measure();
    if (restyle || resized || !this.pattern) this.printPattern();
    this.redraw();
    this.setProgress(0);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.frame && this.view) this.view.cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.stopFinish();
    this.scraps?.destroy();
    releaseSurface(this.pattern);
    this.pattern = null;
    this.strokes.clear();
    this.order.length = 0;
  }

  // ------------------------------------------------------------- drawing

  /** Sizes the backing stores from the canvas's CSS box; true if they changed. */
  private measure(): boolean {
    const cssW = this.canvas.clientWidth;
    const cssH = this.canvas.clientHeight;
    if (!(cssW > 0 && cssH > 0)) return false;
    const { w, h } = backingSize(cssW, cssH, this.view?.devicePixelRatio ?? 1);
    if (w === this.w && h === this.h) return false;
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.scraps?.resize(w, h);
    return true;
  }

  /** Called by the builders for every new piece of tear. */
  private readonly onPiece = (p: TearPiece): void => {
    const key = (this.batchStroke?.serial ?? 0) * 4096 + (p.sub % 4096) + 1;
    if (this.ctx && this.pattern) paintPiece(this.ctx, p, this.w, this.h, this.mask, key);
    this.mask.markTorn(p.hole.data, p.hole.n, key, p.arc);
    if (this.replaying) return;
    this.grid.markPolygon(p.hole.data, p.hole.n);
    if (this.batchSilent) return;
    if (p.distance > 0) this.onTear?.({ distance: p.distance, x: p.x, y: p.y, speed: this.batchSpeed });
    this.peel(p);
  };

  private printPattern(): void {
    releaseSurface(this.pattern);
    this.pattern = this.w > 0 ? createSurface(this.doc, this.w, this.h) : null;
    if (this.pattern) drawPaper(this.pattern.ctx, this.w, this.h, this.style);
  }

  /** Fresh print plus every piece torn so far, in the order it was torn. */
  private redraw(): void {
    const ctx = this.ctx;
    if (!ctx || !this.pattern) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, this.w, this.h);
    this.mask.clear();
    if (this.finished) return;
    ctx.drawImage(this.pattern.canvas, 0, 0);
    if (this.order.length === 0) return;
    this.replaying = true;
    const replay = new Map<number, { builder: TearBuilder; at: number }>();
    for (let i = 0; i < this.order.length; i += 2) {
      const id = this.order[i]!;
      const stroke = this.strokes.get(id);
      if (!stroke) continue;
      let r = replay.get(id);
      if (!r) {
        r = { builder: new TearBuilder(this.style.seed, id), at: 0 };
        replay.set(id, r);
      }
      this.batchStroke = stroke;
      for (let k = this.order[i + 1]!; k > 0; k--) {
        r.builder.push(stroke.pts[r.at]!, stroke.pts[r.at + 1]!, this.onPiece);
        r.at += 2;
      }
    }
    this.batchStroke = null;
    this.replaying = false;
  }

  /** Torn length of a batch, from the stroke's last point (isotropic units). */
  private batchLength(prev: readonly number[], pts: readonly number[]): number {
    let px = prev[prev.length - 2]!;
    let py = prev[prev.length - 1]!;
    let total = 0;
    for (let i = 0; i + 1 < pts.length; i += 2) {
      if (!Number.isFinite(pts[i]!) || !Number.isFinite(pts[i + 1]!)) continue;
      const x = clamp01(pts[i]!);
      const y = clamp01(pts[i + 1]!);
      const dx = x - px;
      const dy = (y - py) * TEAR.aspect;
      total += Math.sqrt(dx * dx + dy * dy);
      px = x;
      py = y;
    }
    return total;
  }

  // ------------------------------------------------------------- scraps

  private reducedMotion(): boolean {
    return this.motion?.matches ?? false;
  }

  private peel(p: TearPiece): void {
    const stroke = this.batchStroke;
    if (!this.scraps || !this.pattern || !stroke || this.reducedMotion()) return;
    if (p.distance === 0) {
      if (Math.random() < 0.6) this.spawnScrap(p, 0);
      return;
    }
    stroke.untilScrap -= p.distance;
    while (stroke.untilScrap <= 0) {
      this.spawnScrap(p, Math.random());
      stroke.untilScrap += scrapGap();
    }
  }

  /** A scrap at one edge of the piece, `back` of the way from its end towards its start. */
  private spawnScrap(p: TearPiece, back: number): void {
    if (!this.scraps || !this.pattern) return;
    const aspect = TEAR.aspect;
    const side = Math.random() < 0.5 ? 1 : -1;
    const nx = -p.dirY * side;
    const ny = p.dirX * side;
    const off = p.halfWidth * (0.8 + Math.random() * 0.4);
    const ix = p.x - p.dirX * p.distance * back + nx * off;
    const iy = p.y * aspect - p.dirY * p.distance * back + ny * off;
    const out = 0.1 + Math.random() * 0.2;
    const pull = 0.05 + Math.random() * 0.25;
    const up = 0.15 + Math.random() * 0.25;
    this.scraps.spawn(
      this.pattern.canvas,
      ix * this.w,
      (iy / aspect) * this.h,
      (nx * out + p.dirX * pull) * this.w,
      (ny * out + p.dirY * pull - up) * this.w,
    );
    this.ensureLoop();
  }

  // ------------------------------------------------------------- frames

  private ensureLoop(): void {
    if (this.frame || !this.view || this.destroyed) return;
    this.frame = this.view.requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    if (this.destroyed) return;
    const dt = this.lastTick > 0 ? Math.min(0.05, (now - this.lastTick) / 1000) : 1 / 60;
    this.lastTick = now;
    let busy = false;
    if (this.finishing && this.ctx) {
      if (this.finishing.step(this.ctx, now)) busy = true;
      else this.completeFinish();
    }
    if (this.scraps?.step(dt)) busy = true;
    if (busy && this.view) this.frame = this.view.requestAnimationFrame(this.tick);
    else this.lastTick = 0;
  };

  private completeFinish(): void {
    this.finishing?.release();
    this.finishing = null;
    this.finished = true;
    if (this.ctx) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    this.setProgress(1);
    const resolve = this.finishResolve;
    this.finishResolve = null;
    resolve?.();
    if (this.pendingResize) {
      this.pendingResize = false;
      this.resize();
    }
  }

  /** Abandons a running fall-away, settling anyone waiting on it. */
  private stopFinish(): void {
    this.finishing?.release();
    this.finishing = null;
    const resolve = this.finishResolve;
    this.finishResolve = null;
    resolve?.();
  }

  private setProgress(value: number): void {
    if (value === this.fraction) return;
    this.fraction = value;
    this.onProgress?.(value);
  }
}

export function createTearEngine(options: TearEngineOptions): TearEngine {
  return new Engine(options);
}
