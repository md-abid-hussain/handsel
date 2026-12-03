import type { Reaction } from "../../shared/protocol";
import type { ParcelLook } from "../gift/wrapping";

/**
 * Flat paper pieces for the effects layer, and how they move. Kept apart
 * from the canvas so the shapes, timings and colours can be checked
 * without a browser.
 */

export type Shape = "rect" | "strip" | "dot" | "tri" | "heart" | "star";

export interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  size: number;
  color: string;
  shape: Shape;
  /** Seconds since it appeared; negative while it waits its turn. */
  age: number;
  life: number;
  gravity: number;
  drag: number;
  /** Side-to-side flutter, in pixels per second, and how fast it rocks. */
  sway: number;
  swayRate: number;
  /** Seconds to fade in (0: there at once). */
  fadeIn: number;
  /** Seconds to fade out at the end of its life. */
  fadeOut: number;
}

type Rand = () => number;

const INK = ["#C5283D", "#EFA72B", "#F5EBDD", "#F3A9B6", "#1C2A4A"];

function pick<T>(items: readonly T[], rand: Rand): T {
  return items[Math.floor(rand() * items.length)] as T;
}

function piece(at: { x: number; y: number }, p: Partial<Piece> & Pick<Piece, "vx" | "vy" | "shape" | "color" | "size">, rand: Rand): Piece {
  return {
    x: at.x,
    y: at.y,
    rot: rand() * Math.PI * 2,
    spin: (rand() - 0.5) * 12,
    age: 0,
    life: 1.5 + rand() * 0.7,
    gravity: 0,
    drag: 1.6,
    sway: 0,
    swayRate: 0,
    fadeIn: 0,
    fadeOut: 1 / 3,
    ...p,
  };
}

/** A handful thrown for a reaction; x, y in pixels. */
export function reactionPieces(kind: Reaction, w: number, h: number, cx: number, cy: number, rand: Rand = Math.random): Piece[] {
  const unit = Math.min(w, h);
  const at = { x: cx, y: cy };
  const pieces: Piece[] = [];
  const base = () => ({ size: unit * (0.012 + rand() * 0.012), gravity: unit * 1.5 });

  if (kind === "confetti") {
    for (let i = 0; i < 54; i++) {
      const angle = -Math.PI / 2 + (rand() - 0.5) * 1.5;
      const speed = unit * (0.9 + rand() * 1.0);
      pieces.push(piece(at, { ...base(), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, shape: pick(["rect", "dot", "tri"] as const, rand), color: pick(INK, rand) }, rand));
    }
  } else if (kind === "heart") {
    for (let i = 0; i < 14; i++) {
      pieces.push(
        piece(
          { x: cx + (rand() - 0.5) * unit * 0.5, y: cy },
          {
            vx: (rand() - 0.5) * unit * 0.12,
            vy: -unit * (0.28 + rand() * 0.3),
            shape: "heart",
            color: pick(["#F3A9B6", "#C5283D"], rand),
            size: unit * (0.022 + rand() * 0.018),
            gravity: -unit * 0.05,
            drag: 0.5,
            spin: (rand() - 0.5) * 1.2,
            rot: (rand() - 0.5) * 0.5,
            life: 1.9 + rand() * 0.6,
          },
          rand,
        ),
      );
    }
  } else if (kind === "clap") {
    for (let i = 0; i < 26; i++) {
      const angle = (i / 26) * Math.PI * 2 + rand() * 0.3;
      const speed = unit * (0.45 + rand() * 0.45);
      pieces.push(
        piece(at, { ...base(), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - unit * 0.2, shape: "star", color: pick(["#EFA72B", "#F5EBDD"], rand), size: unit * (0.016 + rand() * 0.012) }, rand),
      );
    }
  } else {
    for (let i = 0; i < 34; i++) {
      const angle = (i / 34) * Math.PI * 2;
      const speed = unit * 0.7;
      pieces.push(
        piece(at, { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, shape: "dot", color: i % 2 ? "#F5EBDD" : "#F3A9B6", gravity: unit * 0.2, drag: 2.4, life: 1.1, size: unit * 0.011 }, rand),
      );
    }
  }
  return pieces;
}

/** The colours of a gift's own wrapping: the ribbon most, then the paper's inks, then the paper itself. */
export function openingPalette(look: ParcelLook): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (color: string, times: number) => {
    const key = color.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    for (let i = 0; i < times; i++) out.push(color);
  };
  add(look.ribbonColor, 3);
  for (const ink of look.paper.inks) add(ink, 2);
  add(look.paper.base, 1);
  return out;
}

export interface OpeningBurst {
  /** Middle of the box's mouth, in client pixels. */
  x: number;
  y: number;
  /** How wide the box looks on screen, in pixels: the throw scales with it. */
  width: number;
  colors: readonly string[];
  /** Reduced motion: a few flakes that glint and fade by the rim, nothing thrown. */
  gentle: boolean;
  /** Fewer pieces, for small or slow screens. */
  small?: boolean;
  /** Left and right edges of the screen: nothing is thrown much past them. */
  edges?: [number, number];
}

/**
 * Longest a piece of the opening burst can last, from the moment it is
 * thrown: the page fires it as the lid comes away and the contents land
 * soon after, so everything is gone before they are within reach.
 */
export const OPENING_SECONDS = 1.85;

/**
 * Confetti for the moment the lid lifts: two sprays from the rim, thrown up
 * and out to either side so the middle stays clear for the things rising
 * out of the box, falling away while the box is still being looked into.
 */
export function openingPieces(o: OpeningBurst, rand: Rand = Math.random): Piece[] {
  const bw = Math.max(90, o.width);
  const colors = o.colors.length ? o.colors : INK;
  const pieces: Piece[] = [];

  if (o.gentle) {
    for (let i = 0; i < 16; i++) {
      pieces.push(
        piece(
          { x: o.x + (rand() - 0.5) * bw * 1.3, y: o.y - rand() * bw * 0.4 },
          {
            vx: 0,
            vy: bw * (0.03 + rand() * 0.04),
            shape: pick(["rect", "dot"] as const, rand),
            color: pick(colors, rand),
            size: clamp(bw * (0.022 + rand() * 0.01), 3, 9),
            spin: 0,
            drag: 0,
            age: -rand() * 0.25,
            life: 0.9 + rand() * 0.3,
            fadeIn: 0.2,
            fadeOut: 0.45,
          },
          rand,
        ),
      );
    }
    return pieces;
  }

  const count = o.small ? 50 : 80;
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1;
    const tilt = side * (0.3 + rand() * 0.75);
    const speed = bw * (1.9 + rand() * 1.5);
    // Two puffs, a beat apart, like a breath let out as the lid comes off.
    const wait = i < count * 0.6 ? rand() * 0.06 : 0.12 + rand() * 0.1;
    const from = o.x + side * bw * (0.3 + rand() * 0.18);
    // A piece slowed by drag travels about vx / drag sideways: keep that on screen.
    const room = o.edges ? Math.max(0, side < 0 ? from - o.edges[0] : o.edges[1] - from) : Infinity;
    const vx = side * Math.min(Math.abs(Math.sin(tilt) * speed), room * 1.7 * 0.8);
    const shape = rand() < 0.55 ? "rect" : pick(["strip", "dot", "tri"] as const, rand);
    pieces.push(
      piece(
        { x: from, y: o.y + rand() * bw * 0.05 },
        {
          vx,
          vy: -Math.cos(tilt) * speed,
          shape,
          color: pick(colors, rand),
          size: clamp(bw * (0.018 + rand() * 0.016), 4, 11),
          gravity: bw * 2.4,
          drag: 1.7,
          sway: bw * (0.05 + rand() * 0.1),
          swayRate: 5 + rand() * 4,
          age: -wait,
          life: Math.min(OPENING_SECONDS - wait, 1.15 + rand() * 0.45),
          fadeOut: 0.45,
        },
        rand,
      ),
    );
  }
  return pieces;
}

function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

/** Moves a piece on by `dt` seconds. A piece still waiting its turn only counts down. */
export function step(p: Piece, dt: number) {
  const was = p.age;
  p.age += dt;
  if (p.age <= 0) return;
  // Only the part of this frame after it appeared moves it.
  const t = was < 0 ? p.age : dt;
  p.vx -= p.vx * p.drag * t;
  p.vy += (p.gravity - p.vy * p.drag) * t;
  p.x += (p.vx + Math.sin(p.age * p.swayRate + p.rot) * p.sway) * t;
  p.y += p.vy * t;
  p.rot += p.spin * t;
}

/** How visible a piece is now, 0 to 1. */
export function alphaOf(p: Piece): number {
  if (p.age <= 0) return 0;
  const fadeIn = p.fadeIn > 0 ? Math.min(1, p.age / p.fadeIn) : 1;
  const fadeOut = Math.min(1, Math.max(0, (p.life - p.age) / p.fadeOut));
  return Math.min(fadeIn, fadeOut);
}

/** Ends every piece within `seconds`, fading; pieces not yet thrown are dropped. */
export function settle(pieces: Piece[], seconds: number): Piece[] {
  const kept = pieces.filter((p) => p.age > 0);
  for (const p of kept) {
    if (p.life - p.age > seconds) {
      p.life = p.age + seconds;
      p.fadeOut = Math.min(p.fadeOut, seconds);
    }
  }
  return kept;
}
