import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { Reaction } from "../../shared/protocol";

export interface FxHandle {
  /** x, y in viewport fractions; defaults to low centre, like a thrown handful. */
  burst(kind: Reaction, x?: number, y?: number): void;
}

type Shape = "rect" | "dot" | "tri" | "heart" | "star";

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  size: number;
  color: string;
  shape: Shape;
  age: number;
  life: number;
  gravity: number;
  drag: number;
}

const INK = ["#C5283D", "#EFA72B", "#F5EBDD", "#F3A9B6", "#1C2A4A"];

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)] as T;
}

function make(kind: Reaction, w: number, h: number, cx: number, cy: number): Piece[] {
  const unit = Math.min(w, h);
  const pieces: Piece[] = [];
  const add = (p: Partial<Piece> & Pick<Piece, "vx" | "vy" | "shape" | "color">) =>
    pieces.push({
      x: cx,
      y: cy,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 12,
      size: unit * (0.012 + Math.random() * 0.012),
      age: 0,
      life: 1.5 + Math.random() * 0.7,
      gravity: unit * 1.5,
      drag: 1.6,
      ...p,
    });

  if (kind === "confetti") {
    for (let i = 0; i < 54; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.5;
      const speed = unit * (0.9 + Math.random() * 1.0);
      add({ vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, shape: pick(["rect", "dot", "tri"] as const), color: pick(INK) });
    }
  } else if (kind === "heart") {
    for (let i = 0; i < 14; i++) {
      add({
        x: cx + (Math.random() - 0.5) * unit * 0.5,
        vx: (Math.random() - 0.5) * unit * 0.12,
        vy: -unit * (0.28 + Math.random() * 0.3),
        shape: "heart",
        color: pick(["#F3A9B6", "#C5283D"]),
        size: unit * (0.022 + Math.random() * 0.018),
        gravity: -unit * 0.05,
        drag: 0.5,
        spin: (Math.random() - 0.5) * 1.2,
        rot: (Math.random() - 0.5) * 0.5,
        life: 1.9 + Math.random() * 0.6,
      });
    }
  } else if (kind === "clap") {
    for (let i = 0; i < 26; i++) {
      const angle = (i / 26) * Math.PI * 2 + Math.random() * 0.3;
      const speed = unit * (0.45 + Math.random() * 0.45);
      add({ vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - unit * 0.2, shape: "star", color: pick(["#EFA72B", "#F5EBDD"]), size: unit * (0.016 + Math.random() * 0.012) });
    }
  } else {
    for (let i = 0; i < 34; i++) {
      const angle = (i / 34) * Math.PI * 2;
      const speed = unit * 0.7;
      add({ vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, shape: "dot", color: i % 2 ? "#F5EBDD" : "#F3A9B6", gravity: unit * 0.2, drag: 2.4, life: 1.1, size: unit * 0.011 });
    }
  }
  return pieces;
}

function draw(ctx: CanvasRenderingContext2D, p: Piece) {
  const s = p.size;
  ctx.beginPath();
  if (p.shape === "rect") {
    // A flat strip that appears to tumble by squashing on one axis.
    ctx.rect(-s, -s * 0.55 * Math.cos(p.age * 9 + p.rot), s * 2, s * 1.1 * Math.cos(p.age * 9 + p.rot));
  } else if (p.shape === "dot") {
    ctx.arc(0, 0, s * 0.8, 0, Math.PI * 2);
  } else if (p.shape === "tri") {
    ctx.moveTo(0, -s);
    ctx.lineTo(s, s);
    ctx.lineTo(-s, s);
    ctx.closePath();
  } else if (p.shape === "heart") {
    ctx.moveTo(0, s * 0.9);
    ctx.bezierCurveTo(-s * 1.6, -s * 0.2, -s * 0.8, -s * 1.3, 0, -s * 0.45);
    ctx.bezierCurveTo(s * 0.8, -s * 1.3, s * 1.6, -s * 0.2, 0, s * 0.9);
  } else {
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? s * 0.45 : s;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  }
  ctx.fill();
}

/** Full-screen layer for reactions: flat paper shapes, no glow. */
export const Fx = forwardRef<FxHandle>(function Fx(_, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pieces = useRef<Piece[]>([]);
  const frame = useRef(0);
  const last = useRef(0);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useImperativeHandle(ref, () => ({
    burst(kind, x = 0.5, y = 0.82) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      pieces.current.push(...make(kind, w, h, x * w, y * h));
      if (pieces.current.length > 400) pieces.current.splice(0, pieces.current.length - 400);
      if (frame.current) return;

      last.current = performance.now();
      const tick = (now: number) => {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const dt = Math.min(0.05, (now - last.current) / 1000);
        last.current = now;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        pieces.current = pieces.current.filter((p) => p.age < p.life);
        for (const p of pieces.current) {
          p.age += dt;
          p.vx -= p.vx * p.drag * dt;
          p.vy += (p.gravity - p.vy * p.drag) * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.spin * dt;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.min(1, (p.life - p.age) * 3);
          ctx.fillStyle = p.color;
          draw(ctx, p);
          ctx.restore();
        }
        if (pieces.current.length) {
          frame.current = requestAnimationFrame(tick);
        } else {
          frame.current = 0;
          ctx.clearRect(0, 0, w, h);
        }
      };
      frame.current = requestAnimationFrame(tick);
    },
  }));

  return <canvas ref={canvasRef} className="fx-layer" aria-hidden="true" />;
});
