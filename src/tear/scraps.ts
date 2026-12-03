/**
 * Falling scraps: small torn bits of paper that peel off beside a tear,
 * tumble (showing printed front, then white back), sway and fall, then fade.
 * Purely decorative, so the motion uses Math.random.
 *
 * A fixed pool of slots, each owning one small sprite canvas that is reused
 * for every scrap it hosts, keeps allocation flat. Sprites hold four cells:
 * printed front, white back, a dark silhouette (for shading as the scrap
 * turns edge-on) and a soft shadow.
 */
import { createSurface, releaseSurface, type Surface } from "./surface";
import { CORE, SCRAPS } from "./tuning";

const TAU = Math.PI * 2;
const SHADE = "#21170d";
const BACK_EDGE = "rgba(120, 96, 70, 0.25)";

interface Slot {
  live: boolean;
  sprite: Surface | null;
  cell: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  flip: number;
  flipRate: number;
  swayAmp: number;
  swayRate: number;
  swayPhase: number;
  age: number;
  life: number;
}

export class Scraps {
  private readonly doc: Document | null;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly pool: Slot[] = [];
  private readonly shape = new Float64Array(64);
  private w = 0;
  private h = 0;
  private live = 0;
  /** The canvas still shows something that needs clearing. */
  private dirty = false;

  constructor(doc: Document | null, canvas: HTMLCanvasElement) {
    this.doc = doc;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    for (let i = 0; i < SCRAPS.max; i++) {
      this.pool.push({
        live: false,
        sprite: null,
        cell: 0,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        rot: 0,
        spin: 0,
        flip: 0,
        flipRate: 0,
        swayAmp: 0,
        swayRate: 0,
        swayPhase: 0,
        age: 0,
        life: 1,
      });
    }
  }

  resize(w: number, h: number): void {
    this.clear();
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
  }

  /**
   * Peels a scrap off at (x, y) in canvas pixels, printed with `pattern`
   * (sampled at the same spot), with initial velocity in pixels per second.
   */
  spawn(pattern: CanvasImageSource, x: number, y: number, vx: number, vy: number): void {
    if (!this.ctx || this.w === 0) return;
    let slot: Slot | null = null;
    for (const s of this.pool) {
      if (!s.live) {
        slot = s;
        break;
      }
    }
    if (!slot) return;
    const [sMin, sMax] = SCRAPS.size;
    const r = (sMin + Math.random() * (sMax - sMin)) * this.w;
    const cell = Math.ceil(r * 2.6) + 8;
    if (!slot.sprite || slot.sprite.canvas.width < cell * 4 || slot.sprite.canvas.height < cell) {
      releaseSurface(slot.sprite);
      // Room for the biggest scrap, so the sprite is made once per slot.
      const max = Math.ceil(sMax * this.w * 2.6) + 8;
      slot.sprite = createSurface(this.doc, max * 4, max);
      if (!slot.sprite) return;
    }
    this.paintSprite(slot.sprite.ctx, pattern, x, y, r, cell);
    const [lMin, lMax] = SCRAPS.life;
    slot.live = true;
    slot.cell = cell;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.rot = Math.random() * TAU;
    slot.spin = (Math.random() - 0.5) * 2 * (1.5 + Math.random() * 4);
    slot.flip = (Math.random() - 0.5) * 0.8;
    slot.flipRate = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 7);
    slot.swayAmp = (0.015 + Math.random() * 0.03) * this.w;
    slot.swayRate = 3.5 + Math.random() * 4;
    slot.swayPhase = Math.random() * TAU;
    slot.age = 0;
    slot.life = lMin + Math.random() * (lMax - lMin);
    this.live++;
  }

  /** Advances and redraws. Returns true while anything is still on screen. */
  step(dt: number): boolean {
    const ctx = this.ctx;
    if (!ctx) return false;
    if (this.live === 0) {
      if (this.dirty) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.w, this.h);
        this.dirty = false;
      }
      return false;
    }
    const g = SCRAPS.gravity * this.w;
    for (const s of this.pool) {
      if (!s.live) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.live = false;
        this.live--;
        continue;
      }
      // Paper is mostly air resistance: it reaches a slow terminal speed and sways.
      s.vy += (g - SCRAPS.drag * s.vy) * dt;
      s.vx -= SCRAPS.drag * 0.6 * s.vx * dt;
      s.x += (s.vx + s.swayAmp * s.swayRate * Math.cos(s.swayRate * s.age + s.swayPhase)) * dt;
      s.y += s.vy * dt;
      s.rot += s.spin * dt;
      s.flip += s.flipRate * dt;
    }
    this.draw(ctx);
    return true;
  }

  clear(): void {
    for (const s of this.pool) s.live = false;
    this.live = 0;
    if (this.ctx && this.dirty) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.w, this.h);
    }
    this.dirty = false;
  }

  destroy(): void {
    this.clear();
    for (const s of this.pool) {
      releaseSurface(s.sprite);
      s.sprite = null;
    }
  }

  private draw(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, this.w, this.h);
    const edge = 0.12 * this.w;
    for (const s of this.pool) {
      if (!s.live || !s.sprite) continue;
      const t = s.age / s.life;
      let fade = t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45;
      if (s.y > this.h - edge) fade *= Math.max(0, (this.h - s.y) / edge);
      if (fade <= 0.01) continue;
      // Peeling: grows a little and lifts its shadow in the first moments.
      const lift = Math.min(1, s.age / 0.16);
      const scale = 0.84 + 0.16 * (1 - (1 - lift) * (1 - lift));
      const elev = (0.003 + 0.007 * lift) * this.w;
      const c = Math.cos(s.flip);
      const back = c < 0;
      const across = (back ? -1 : 1) * Math.max(0.05, Math.abs(c)) * scale;
      const cr = Math.cos(s.rot);
      const sr = Math.sin(s.rot);
      const a = cr * across;
      const b = sr * across;
      const cc = -sr * scale;
      const d = cr * scale;
      const cell = s.cell;
      const half = cell / 2;
      const img = s.sprite.canvas;

      ctx.globalAlpha = 0.32 * fade;
      ctx.setTransform(a, b, cc, d, s.x + elev * 0.4, s.y + elev);
      ctx.drawImage(img, cell * 3, 0, cell, cell, -half, -half, cell, cell);

      ctx.globalAlpha = fade;
      ctx.setTransform(a, b, cc, d, s.x, s.y);
      ctx.drawImage(img, back ? cell : 0, 0, cell, cell, -half, -half, cell, cell);

      // Turning edge-on to the lamp darkens it.
      const shade = (1 - Math.abs(c)) * 0.28 + (back ? 0.05 : 0);
      if (shade > 0.02) {
        ctx.globalAlpha = fade * shade;
        ctx.drawImage(img, cell * 2, 0, cell, cell, -half, -half, cell, cell);
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    this.dirty = true;
  }

  /** A small torn polygon of radius about r, centred on the origin, into `shape`. */
  private makeShape(r: number): number {
    const shape = this.shape;
    const base = 5 + Math.floor(Math.random() * 3);
    const offset = Math.random() * TAU;
    let n = 0;
    let fx = 0;
    let fy = 0;
    let px = 0;
    let py = 0;
    for (let i = 0; i <= base; i++) {
      let x: number;
      let y: number;
      if (i < base) {
        const a = offset + ((i + (Math.random() - 0.5) * 0.6) / base) * TAU;
        const k = r * (0.55 + 0.45 * Math.random());
        x = Math.cos(a) * k;
        y = Math.sin(a) * k;
      } else {
        x = fx;
        y = fy;
      }
      if (i === 0) {
        fx = x;
        fy = y;
      } else {
        // Two jagged points between corners: torn, not cut.
        const ex = x - px;
        const ey = y - py;
        for (let j = 1; j <= 2; j++) {
          const t = j / 3;
          const jag = (Math.random() - 0.5) * 0.28;
          shape[n++] = px + ex * t - ey * jag;
          shape[n++] = py + ey * t + ex * jag;
        }
      }
      if (i < base) {
        shape[n++] = x;
        shape[n++] = y;
      }
      px = x;
      py = y;
    }
    return n >> 1;
  }

  private trace(c: CanvasRenderingContext2D, n: number, cx: number, cy: number): void {
    const s = this.shape;
    c.beginPath();
    c.moveTo(cx + s[0]!, cy + s[1]!);
    for (let i = 1; i < n; i++) c.lineTo(cx + s[i * 2]!, cy + s[i * 2 + 1]!);
    c.closePath();
  }

  private paintSprite(c: CanvasRenderingContext2D, pattern: CanvasImageSource, px: number, py: number, r: number, cell: number): void {
    const n = this.makeShape(r);
    const half = cell / 2;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
    c.shadowColor = "transparent";
    c.clearRect(0, 0, cell * 4, cell);
    const sw = this.w;
    const sh = this.h;
    // Source square around the spot, kept inside the pattern.
    const sx = Math.min(Math.max(0, px - half), Math.max(0, sw - cell));
    const sy = Math.min(Math.max(0, py - half), Math.max(0, sh - cell));

    // Front: the print, with a torn white rim (inner half of a centred stroke).
    c.save();
    this.trace(c, n, half, half);
    c.clip();
    c.drawImage(pattern, sx, sy, cell, cell, 0, 0, cell, cell);
    c.strokeStyle = CORE;
    c.lineJoin = "round";
    c.lineWidth = Math.max(1.6, r * 0.22);
    c.stroke();
    c.restore();

    // Back: plain stock with the print faintly showing through, mirrored.
    c.save();
    this.trace(c, n, cell + half, half);
    c.fillStyle = CORE;
    c.fill();
    c.clip();
    c.globalAlpha = 0.08;
    c.translate(cell * 2, 0);
    c.scale(-1, 1);
    c.drawImage(pattern, sx, sy, cell, cell, 0, 0, cell, cell);
    c.restore();
    c.save();
    this.trace(c, n, cell + half, half);
    c.strokeStyle = BACK_EDGE;
    c.lineWidth = 1;
    c.stroke();
    c.restore();

    // Silhouette for shading.
    this.trace(c, n, cell * 2 + half, half);
    c.fillStyle = SHADE;
    c.fill();

    // Soft shadow: draw the shape far off to the left; only its blur lands in the cell.
    c.save();
    c.beginPath();
    c.rect(cell * 3, 0, cell, cell);
    c.clip();
    const far = cell * 8;
    this.trace(c, n, cell * 3 + half - far, half);
    c.shadowColor = "rgba(0, 0, 0, 0.6)";
    c.shadowBlur = Math.max(2, r * 0.35);
    c.shadowOffsetX = far;
    c.fillStyle = "#000";
    c.fill();
    c.restore();
  }
}
