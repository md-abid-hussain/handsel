/**
 * Paints one tear piece onto the paper canvas, in this order:
 *   1. warm-white rim (feathered outer part, then solid core) — source-atop,
 *      so it only lands on paper that is still there;
 *   2. hairs feathering the rim into the print;
 *   3. a thin line along the cut, darker where the cut face turns away from
 *      the lamp: the thickness of the paper;
 *   4. the hole itself — destination-out, fully transparent;
 *   5. loose fibres hanging into the new hole — source-over, so they show
 *      (and catch the page's drop shadow) against the box below. Fibres that
 *      would hang into an older hole are left out (see TornMask), so a tear
 *      crossing an earlier one never leaves fibres floating in mid-air.
 */
import type { TornMask } from "./coverage";
import type { TearPiece } from "./geometry";
import type { Outline } from "./outline";
import { CORE, LINES, TEAR } from "./tuning";

const FEATHER = `rgba(251, 247, 240, ${LINES.featherAlpha})`;
const TUFT = "rgba(251, 247, 240, 0.55)";
const FIBRE = "rgba(251, 247, 240, 0.92)";

/**
 * `mask` holds the holes torn before this piece; `key` identifies the
 * piece's (sub)stroke in it.
 */
export function paintPiece(
  ctx: CanvasRenderingContext2D,
  p: TearPiece,
  w: number,
  h: number,
  mask: TornMask | null,
  key: number,
): void {
  ctx.globalAlpha = 1;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.globalCompositeOperation = "source-atop";
  fill(ctx, p.rimFeather, w, h, FEATHER);
  fill(ctx, p.rimSolid, w, h, CORE);

  if (p.tufts.n > 0) {
    ctx.beginPath();
    for (let i = 0; i + 1 < p.tufts.n; i += 2) {
      ctx.moveTo(p.tufts.x(i) * w, p.tufts.y(i) * h);
      ctx.lineTo(p.tufts.x(i + 1) * w, p.tufts.y(i + 1) * h);
    }
    ctx.strokeStyle = TUFT;
    ctx.lineWidth = Math.max(LINES.tuftMinPx, w * LINES.tuft);
    ctx.stroke();
  }

  // Centred on the cut and twice as wide: the hole removes the inner half.
  ctx.strokeStyle = LINES.edgeColor;
  ctx.lineWidth = 2 * Math.max(LINES.edgeMinPx, w * LINES.edge);
  edgeLine(ctx, p.edgeA, w, h, LINES.edgeAlpha + LINES.edgeShadeAlpha * p.shadeA);
  edgeLine(ctx, p.edgeB, w, h, LINES.edgeAlpha + LINES.edgeShadeAlpha * p.shadeB);
  ctx.globalAlpha = 1;

  ctx.globalCompositeOperation = "destination-out";
  fill(ctx, p.hole, w, h, "#000");
  ctx.globalCompositeOperation = "source-over";

  const f = p.fibres;
  if (f.n < 3) return;
  const start = p.arc - p.distance;
  let any = false;
  ctx.beginPath();
  for (let i = 0; i + 2 < f.n; i += 3) {
    if (mask) {
      const mx = (f.x(i) + f.x(i + 2)) / 2;
      const my = (f.y(i) + f.y(i + 2)) / 2;
      if (mask.tornBefore(mx, my, key, start, TEAR.fibreRecent)) continue;
      if (mask.tornBefore(f.x(i + 2), f.y(i + 2), key, start, TEAR.fibreRecent)) continue;
    }
    ctx.moveTo(f.x(i) * w, f.y(i) * h);
    ctx.quadraticCurveTo(f.x(i + 1) * w, f.y(i + 1) * h, f.x(i + 2) * w, f.y(i + 2) * h);
    any = true;
  }
  if (!any) return;
  ctx.strokeStyle = FIBRE;
  ctx.lineWidth = Math.max(LINES.fibreMinPx, w * LINES.fibre);
  ctx.stroke();
}

function fill(ctx: CanvasRenderingContext2D, o: Outline, w: number, h: number, style: string): void {
  if (o.n < 3) return;
  ctx.beginPath();
  trace(ctx, o, w, h);
  ctx.closePath();
  ctx.fillStyle = style;
  ctx.fill();
}

function edgeLine(ctx: CanvasRenderingContext2D, o: Outline, w: number, h: number, alpha: number): void {
  if (o.n < 2) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.beginPath();
  trace(ctx, o, w, h);
  ctx.stroke();
}

function trace(ctx: CanvasRenderingContext2D, o: Outline, w: number, h: number): void {
  ctx.moveTo(o.x(0) * w, o.y(0) * h);
  for (let i = 1; i < o.n; i++) ctx.lineTo(o.x(i) * w, o.y(i) * h);
}
