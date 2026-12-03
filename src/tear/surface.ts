/**
 * Offscreen canvases and backing-store sizing. Nothing here touches globals
 * at import time; documents are always passed in.
 */
import { SURFACE } from "./tuning";

export interface Surface {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: CanvasRenderingContext2D;
}

/** A w×h offscreen canvas from `doc`, or an OffscreenCanvas when there is no document. */
export function createSurface(doc: Document | null | undefined, w: number, h: number): Surface | null {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  if (doc) {
    const canvas = doc.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    return ctx ? { canvas, ctx } : null;
  }
  if (typeof OffscreenCanvas === "function") {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    // The 2D APIs used here are identical on both context types.
    return ctx ? { canvas, ctx: ctx as unknown as CanvasRenderingContext2D } : null;
  }
  return null;
}

/** Frees a surface's pixels now rather than whenever it is collected. */
export function releaseSurface(surface: Surface | null): void {
  if (!surface) return;
  surface.canvas.width = 0;
  surface.canvas.height = 0;
}

/**
 * Backing-store size for a canvas shown at cssW×cssH: device pixels with the
 * ratio capped, and the longer side capped.
 */
export function backingSize(cssW: number, cssH: number, dpr: number): { w: number; h: number } {
  const ratio = Math.min(Math.max(dpr || 1, 1), SURFACE.maxDpr);
  let w = Math.round(cssW * ratio);
  let h = Math.round(cssH * ratio);
  const k = SURFACE.maxSide / Math.max(w, h);
  if (k < 1) {
    w = Math.round(w * k);
    h = Math.round(h * k);
  }
  return { w: Math.max(1, w), h: Math.max(1, h) };
}
