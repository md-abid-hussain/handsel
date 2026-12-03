/**
 * Flat artwork for the 3D parcel: the printed paper on each side, the mask
 * that says where the gold-foil ink is, and the faces of the paper things
 * inside the box. Everything here is drawn on 2D canvases and handed to the
 * scene as textures.
 */
import { drawPaper } from "../tear";
import type { PaperStyle } from "../tear/contract";
import type { BoxItem, PaperFace } from "./scene";

const FOIL_INK = "#efa72b";

function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return ctx ? [canvas, ctx] : null;
}

/**
 * Where the marigold ink is printed, as a material map: green is roughness,
 * blue is metalness. The pattern is redrawn with that one ink in black on
 * white (black survives the paper's overprint blending), then thresholded.
 * Returns null for papers without that ink.
 */
export function foilMask(style: PaperStyle, w: number, h: number): HTMLCanvasElement | null {
  const index = style.inks.findIndex((ink) => ink.toLowerCase() === FOIL_INK);
  if (index < 0) return null;
  const made = canvasOf(w, h);
  if (!made) return null;
  const [canvas, ctx] = made;
  drawPaper(ctx, w, h, { ...style, base: "#ffffff", inks: style.inks.map((_, i) => (i === index ? "#000000" : "#ffffff")) });
  const image = ctx.getImageData(0, 0, w, h);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const foil = ((data[i] ?? 255) + (data[i + 1] ?? 255) + (data[i + 2] ?? 255)) / 3 < 120;
    data[i] = 0;
    data[i + 1] = foil ? 78 : 184;
    data[i + 2] = foil ? 150 : 0;
    data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** The four wrapped sides of the parcel, drawn for `style`. */
export function wrappedSides(style: PaperStyle): { front: PaperFace; back: PaperFace; left: PaperFace; right: PaperFace } {
  const px = 512;
  const tall = Math.round(px * 0.4);
  const long = Math.round(px * 1.2);
  return {
    front: sideFace(style, px, tall, 11, true),
    back: sideFace(style, px, tall, 23, true),
    left: sideFace(style, long, tall, 37, false),
    right: sideFace(style, long, tall, 51, false),
  };
}

/** Untorn paper for the top, for a parcel nobody tears (the packing table). */
export function wholeTop(style: PaperStyle): PaperFace {
  const made = canvasOf(600, 720);
  if (!made) throw new Error("2D canvas is unavailable");
  const [canvas, ctx] = made;
  drawPaper(ctx, 600, 720, style);
  return { map: canvas, foil: foilMask(style, 512, 614), whole: canvas };
}

/**
 * The engine's canvas is the top's colour map; this pairs it with its foil
 * mask and an untorn print of the same paper, for the strips that lift off.
 */
export function topFace(style: PaperStyle, paperCanvas: HTMLCanvasElement): PaperFace {
  const made = canvasOf(450, 540);
  let whole: HTMLCanvasElement | undefined;
  if (made) {
    drawPaper(made[1], 450, 540, style);
    whole = made[0];
  }
  return { map: paperCanvas, foil: foilMask(style, 512, 614), whole };
}

/**
 * One wrapped side. `ends` draws the folded triangular flaps of the short
 * ends of a parcel; the long sides just get the overlap seam.
 */
export function sideFace(style: PaperStyle, w: number, h: number, seedOffset: number, ends: boolean): PaperFace {
  const side = { ...style, seed: style.seed + seedOffset };
  const made = canvasOf(w, h);
  if (!made) throw new Error("2D canvas is unavailable");
  const [canvas, ctx] = made;
  drawPaper(ctx, w, h, side);

  // A folded edge of paper lying over more paper: a soft shade cast on the
  // paper beneath (on the side away from the lamp, which is above), a fine
  // dark line where the edge is, and a lit hairline on the edge itself.
  const edge = (pts: Array<[number, number]>) => {
    const path = () => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    };
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(30,18,8,0.5)";
    ctx.shadowBlur = h * 0.035;
    ctx.shadowOffsetY = h * 0.012;
    ctx.strokeStyle = "rgba(30,18,8,0.22)";
    ctx.lineWidth = Math.max(1, h * 0.008);
    path();
    ctx.stroke();
    ctx.restore();
    ctx.lineWidth = Math.max(1, h * 0.006);
    ctx.strokeStyle = "rgba(255,250,240,0.42)";
    ctx.save();
    ctx.translate(0, -ctx.lineWidth);
    path();
    ctx.stroke();
    ctx.restore();
  };
  if (ends) {
    // The end of a wrapped box: the top flap folded down over the sides'
    // tucks, its point resting part-way down, the bottom flap folded up under it.
    edge([
      [0, h * 0.02],
      [w * 0.5, h * 0.64],
      [w, h * 0.02],
    ]);
    // The tucks' own edges, fainter, running into the corners.
    ctx.globalAlpha = 0.5;
    edge([
      [w * 0.5, h * 0.64],
      [w * 0.5, h],
    ]);
    ctx.globalAlpha = 1;
  } else {
    // The long seam where the paper overlaps itself.
    edge([
      [0, h * 0.52],
      [w, h * 0.52],
    ]);
  }

  // Light on a standing side: brightest just under the rounded top edge,
  // darkening towards the felt where little light reaches.
  const light = ctx.createLinearGradient(0, 0, 0, h);
  light.addColorStop(0, "rgba(255,248,232,0.16)");
  light.addColorStop(0.08, "rgba(255,248,232,0.05)");
  light.addColorStop(0.45, "rgba(0,0,0,0)");
  light.addColorStop(0.86, "rgba(20,12,6,0.14)");
  light.addColorStop(1, "rgba(20,12,6,0.34)");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, w, h);
  return { map: canvas, foil: foilMask(side, w, h) };
}

function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  const image = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    image.data[i] = Math.max(0, Math.min(255, (image.data[i] ?? 0) + n));
    image.data[i + 1] = Math.max(0, Math.min(255, (image.data[i + 1] ?? 0) + n));
    image.data[i + 2] = Math.max(0, Math.min(255, (image.data[i + 2] ?? 0) + n));
  }
  ctx.putImageData(image, 0, 0);
}

/** A page of handwriting: wavering lines of joined loops, never legible. */
function letterFace(): BoxItem {
  const made = canvasOf(460, 340);
  if (!made) throw new Error("2D canvas is unavailable");
  const [canvas, ctx] = made;
  ctx.fillStyle = "#FBF7F0";
  ctx.fillRect(0, 0, 460, 340);
  ctx.strokeStyle = "rgba(27,26,23,0.78)";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  for (let line = 0; line < 7; line++) {
    const y = 56 + line * 38;
    const end = line === 6 ? 210 : 410 - Math.random() * 60;
    ctx.beginPath();
    let x = 44;
    ctx.moveTo(x, y);
    while (x < end) {
      const step = 5 + Math.random() * 7;
      const word = Math.random() < 0.12;
      if (word) {
        x += 14;
        ctx.moveTo(x, y + (Math.random() - 0.5) * 3);
        continue;
      }
      ctx.quadraticCurveTo(x + step / 2, y - 7 - Math.random() * 9, x + step, y + (Math.random() - 0.5) * 4);
      x += step;
    }
    ctx.stroke();
  }
  // Two fold lines, from having been folded in thirds.
  ctx.strokeStyle = "rgba(0,0,0,0.08)";
  ctx.lineWidth = 2;
  for (const y of [113, 226]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(460, y);
    ctx.stroke();
  }
  grain(ctx, 460, 340, 10);
  return { face: canvas, width: 0.46, depth: 0.34 };
}

/** A ticket stub: a marigold panel, a perforation, a numbered end. */
function ticketFace(): BoxItem {
  const made = canvasOf(400, 210);
  if (!made) throw new Error("2D canvas is unavailable");
  const [canvas, ctx] = made;
  ctx.fillStyle = "#EFA72B";
  ctx.fillRect(0, 0, 400, 210);
  ctx.fillStyle = "#FBF7F0";
  ctx.fillRect(14, 14, 272, 182);
  ctx.fillStyle = "#1C2A4A";
  ctx.fillRect(34, 40, 150, 16);
  ctx.fillStyle = "rgba(27,26,23,0.55)";
  ctx.fillRect(34, 74, 220, 7);
  ctx.fillRect(34, 92, 180, 7);
  ctx.fillStyle = "#C5283D";
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 14 : 30;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    ctx.lineTo(228 + Math.cos(a) * r, 150 + Math.sin(a) * r);
  }
  ctx.fill();
  ctx.strokeStyle = "rgba(27,26,23,0.5)";
  ctx.setLineDash([7, 7]);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(300, 10);
  ctx.lineTo(300, 200);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#1B1A17";
  ctx.font = '400 54px "Caprasimo", Georgia, serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("1", 350, 108);
  grain(ctx, 400, 210, 10);
  return { face: canvas, width: 0.4, depth: 0.21 };
}

/** A strip of three coupons with perforations between them. */
function couponsFace(): BoxItem {
  const made = canvasOf(220, 440);
  if (!made) throw new Error("2D canvas is unavailable");
  const [canvas, ctx] = made;
  ctx.fillStyle = "#F3A9B6";
  ctx.fillRect(0, 0, 220, 440);
  for (let i = 0; i < 3; i++) {
    const top = 14 + i * 142;
    ctx.fillStyle = "#FBF7F0";
    ctx.fillRect(14, top, 192, 128);
    ctx.fillStyle = "#C5283D";
    ctx.fillRect(30, top + 20, 96, 12);
    ctx.strokeStyle = "rgba(27,26,23,0.7)";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (let line = 0; line < 2; line++) {
      const y = top + 62 + line * 28;
      ctx.beginPath();
      ctx.moveTo(30, y);
      for (let x = 30; x < 180 - line * 40; x += 8) {
        ctx.quadraticCurveTo(x + 4, y - 8 - Math.random() * 6, x + 8, y + (Math.random() - 0.5) * 3);
      }
      ctx.stroke();
    }
    if (i < 2) {
      ctx.strokeStyle = "rgba(27,26,23,0.45)";
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(6, top + 135);
      ctx.lineTo(214, top + 135);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  grain(ctx, 220, 440, 10);
  return { face: canvas, width: 0.22, depth: 0.44 };
}

/** Stand-in contents until a real gift supplies its own. */
export function sampleItems(): BoxItem[] {
  return [letterFace(), ticketFace(), couponsFace()];
}
