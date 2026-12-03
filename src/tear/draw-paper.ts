/**
 * Prints a wrapping paper: flat spot inks on a warm-white stock, the way a
 * 1950s gift wrap was made. The ground plate is knocked out under every
 * motif, each ink plate overprints (multiplies) the others, every plate sits
 * a hair off register, then fine grain and a soft, uneven lamp light.
 */
import { rng } from "../../shared/rng";
import type { PaperStyle } from "./contract";
import { layoutPattern, type PatternLayout, type Prim, type Shift } from "./pattern-layout";
import { createSurface } from "./surface";
import { CORE } from "./tuning";

const TAU = Math.PI * 2;
const GRAIN_SIZE = 128;

const layouts = new Map<string, PatternLayout>();
/** Grain tile, made on first use; null when no canvas can be made (tests). */
let grain: CanvasImageSource | null | undefined;

/** Draws the whole pattern into (0, 0, w, h) of ctx's current coordinate space. */
export function drawPaper(ctx: CanvasRenderingContext2D, w: number, h: number, style: PaperStyle): void {
  if (!(w > 0 && h > 0)) return;
  const layout = layoutFor(style, h / w);
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.fillStyle = style.base;
  ctx.fillRect(0, 0, w, h);

  // Bare stock wherever a motif will print.
  ctx.fillStyle = CORE;
  ctx.strokeStyle = CORE;
  plate(ctx, layout.prims, -1, w, layout.groundShift);

  ctx.globalCompositeOperation = "multiply";
  ctx.globalAlpha = 0.97;
  for (let i = 0; i < style.inks.length; i++) {
    const ink = style.inks[i]!;
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    plate(ctx, layout.prims, i, w, layout.shifts[i] ?? { x: 0, y: 0 });
  }

  grainOver(ctx, w, h);
  lampLight(ctx, w, h, style.seed);
  ctx.restore();
}

function layoutFor(style: PaperStyle, aspect: number): PatternLayout {
  const key = `${style.pattern}|${style.seed}|${style.inks.length}|${aspect.toFixed(3)}`;
  let layout = layouts.get(key);
  if (!layout) {
    if (layouts.size > 32) layouts.clear();
    layout = layoutPattern(style.pattern, style.seed, style.inks.length, aspect);
    layouts.set(key, layout);
  }
  return layout;
}

/** Prints one plate (ink index, or -1 for every motif) with its registration shift. */
function plate(ctx: CanvasRenderingContext2D, prims: readonly Prim[], ink: number, scale: number, shift: Shift): void {
  const dx = shift.x * scale;
  const dy = shift.y * scale;
  // All fills of a plate in one path: overlapping shapes on one plate print once.
  ctx.beginPath();
  for (const p of prims) {
    if (ink >= 0 && p.ink !== ink) continue;
    if (p.kind === "disc") {
      const x = p.x * scale + dx;
      const y = p.y * scale + dy;
      ctx.moveTo(x + p.r * scale, y);
      ctx.arc(x, y, p.r * scale, 0, TAU);
      ctx.closePath();
    } else if (p.kind === "poly") {
      const pts = p.pts;
      ctx.moveTo(pts[0]! * scale + dx, pts[1]! * scale + dy);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i]! * scale + dx, pts[i + 1]! * scale + dy);
      ctx.closePath();
    }
  }
  ctx.fill();
  for (const p of prims) {
    if (p.kind !== "line" || (ink >= 0 && p.ink !== ink)) continue;
    const pts = p.pts;
    ctx.beginPath();
    ctx.moveTo(pts[0]! * scale + dx, pts[1]! * scale + dy);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i]! * scale + dx, pts[i + 1]! * scale + dy);
    ctx.lineWidth = p.width * scale;
    ctx.stroke();
  }
}

/** Fine paper grain, tiled; soft-light keeps the inks' average colour. */
function grainOver(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const tile = grainTile(ctx);
  if (!tile) return;
  const size = Math.round(GRAIN_SIZE * Math.max(1, w / 640));
  ctx.globalCompositeOperation = "soft-light";
  ctx.globalAlpha = 0.7;
  for (let y = 0; y < h; y += size) {
    for (let x = 0; x < w; x += size) ctx.drawImage(tile, x, y, size, size);
  }
  ctx.globalAlpha = 1;
}

function grainTile(ctx: CanvasRenderingContext2D): CanvasImageSource | null {
  if (grain !== undefined) return grain;
  grain = null;
  const owner = (ctx.canvas as HTMLCanvasElement | undefined)?.ownerDocument;
  const surface = owner || typeof OffscreenCanvas === "function" ? createSurface(owner, GRAIN_SIZE, GRAIN_SIZE) : null;
  if (!surface || typeof surface.ctx.createImageData !== "function") return null;
  const n = GRAIN_SIZE;
  const rand = rng(0x67a1e);
  // Mottle: a coarse lattice that wraps, so the tile repeats seamlessly.
  const m = 8;
  const mottle = new Float32Array(m * m);
  for (let i = 0; i < mottle.length; i++) mottle[i] = rand() * 2 - 1;
  const value = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const gx = (x / n) * m;
      const gy = (y / n) * m;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const fx = gx - x0;
      const fy = gy - y0;
      const at = (i: number, j: number) => mottle[((j + m) % m) * m + ((i + m) % m)]!;
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
      const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
      value[y * n + x] = (rand() + rand() - 1) * 20 + (top + (bottom - top) * fy) * 9;
    }
  }
  // A few fibres in the stock, lighter or darker, wrapping round the tile.
  for (let f = 0; f < 46; f++) {
    let x = rand() * n;
    let y = rand() * n;
    let a = rand() * TAU;
    const len = 5 + rand() * 16;
    const tone = (rand() < 0.5 ? -1 : 1) * (10 + rand() * 14);
    for (let s = 0; s < len; s++) {
      const ix = ((Math.floor(x) % n) + n) % n;
      const iy = ((Math.floor(y) % n) + n) % n;
      value[iy * n + ix] = value[iy * n + ix]! + tone;
      a += (rand() - 0.5) * 0.5;
      x += Math.cos(a);
      y += Math.sin(a);
    }
  }
  const img = surface.ctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const v = Math.max(0, Math.min(255, 128 + value[i]!));
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  surface.ctx.putImageData(img, 0, 0);
  grain = surface.canvas;
  return grain;
}

/** A lamp above and to the left, falling off unevenly; never a visible gradient. */
function lampLight(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  if (typeof ctx.createRadialGradient !== "function") return;
  const rand = rng(seed ^ 0x9e3779b9);
  const big = Math.max(w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "soft-light";
  glow(ctx, w, h, w * 0.2, h * 0.06, big * 1.1, "255,246,226", 0.2);
  glow(ctx, w, h, w * 1.05, h * 1.08, big * 0.9, "24,14,6", 0.3);
  for (let i = 0; i < 3; i++) {
    const tone = i === 1 ? "255,246,226" : "24,14,6";
    glow(ctx, w, h, rand() * w, rand() * h, big * (0.22 + rand() * 0.22), tone, 0.1);
  }
}

function glow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  x: number,
  y: number,
  r: number,
  rgb: string,
  alpha: number,
): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.45})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}
