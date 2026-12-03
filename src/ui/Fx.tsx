import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { Reaction } from "../../shared/protocol";
import { alphaOf, openingPieces, reactionPieces, settle, step, type OpeningBurst, type Piece } from "./confetti";

export interface FxHandle {
  /** x, y in viewport fractions; defaults to low centre, like a thrown handful. */
  burst(kind: Reaction, x?: number, y?: number): void;
  /**
   * Confetti out of an opened box, in its own colours. Under reduced motion
   * only a few flakes glint by the rim and fade.
   */
  celebrate(at: Omit<OpeningBurst, "gentle" | "small" | "edges">): void;
  /** Fades out whatever is still in the air within `seconds`. */
  settle(seconds?: number): void;
}

/** Most pieces on screen at once. */
const MAX_PIECES = 400;

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function draw(ctx: CanvasRenderingContext2D, p: Piece) {
  const s = p.size;
  ctx.beginPath();
  if (p.shape === "rect" || p.shape === "strip") {
    // A flat piece of paper that seems to tumble by squashing on one axis.
    const long = p.shape === "strip" ? 1.7 : 1;
    const thin = p.shape === "strip" ? 0.32 : 0.55;
    const turn = Math.cos(p.age * 9 + p.rot);
    ctx.rect(-s * long, -s * thin * turn, s * 2 * long, s * 2 * thin * turn);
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

/** Full-screen layer for bursts of paper: flat shapes, no glow, never in the way of a tap. */
export const Fx = forwardRef<FxHandle>(function Fx(_, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pieces = useRef<Piece[]>([]);
  const frame = useRef(0);
  const last = useRef(0);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  useImperativeHandle(ref, () => {
    /** Sizes the canvas to the window; false when there is nothing to draw on. */
    function fit(): boolean {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(window.innerWidth * dpr);
      const h = Math.round(window.innerHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return true;
    }

    function add(more: Piece[]) {
      pieces.current.push(...more);
      if (pieces.current.length > MAX_PIECES) pieces.current.splice(0, pieces.current.length - MAX_PIECES);
      if (frame.current) return;
      last.current = performance.now();
      frame.current = requestAnimationFrame(tick);
    }

    function tick(now: number) {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) {
        frame.current = 0;
        return;
      }
      const dpr = canvas.width / Math.max(1, window.innerWidth);
      const dt = Math.min(0.05, (now - last.current) / 1000);
      last.current = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.current = pieces.current.filter((p) => p.age < p.life);
      for (const p of pieces.current) {
        step(p, dt);
        const alpha = alphaOf(p);
        if (alpha <= 0) continue;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        draw(ctx, p);
        ctx.restore();
      }
      if (pieces.current.length) {
        frame.current = requestAnimationFrame(tick);
      } else {
        frame.current = 0;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    return {
      burst(kind, x = 0.5, y = 0.82) {
        if (reducedMotion() || !fit()) return;
        const w = window.innerWidth;
        const h = window.innerHeight;
        add(reactionPieces(kind, w, h, x * w, y * h));
      },
      celebrate(at) {
        if (!fit()) return;
        const small = window.innerWidth < 720 || window.matchMedia("(pointer: coarse)").matches;
        add(openingPieces({ ...at, gentle: reducedMotion(), small, edges: [0, window.innerWidth] }));
      },
      settle(seconds = 0.3) {
        pieces.current = settle(pieces.current, seconds);
      },
    };
  }, []);

  return <canvas ref={canvasRef} className="fx-layer" aria-hidden="true" />;
});
