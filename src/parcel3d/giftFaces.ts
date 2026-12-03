/**
 * Faces for the things in a real gift's box, drawn from the gift itself, so
 * what rises out of the box is recognisably what then lies on the table:
 * the letter's first lines in handwriting, the first photo as a print, the
 * coupons' title and count, the ticket's title, a sleeve for the voice note.
 *
 * Small canvases. Each face is drawn at once with fallback fonts, then drawn
 * again when the fonts (and, for the photo, the picture) have loaded; a
 * picture that fails to load leaves a plain print.
 */
import { GIFT_API, type Gift, type GiftObject } from "../../shared/gift";
import { sampleItems } from "./faces";
import type { BoxItem } from "./scene";

const INK = "#1B1A17";
const CORE = "#FBF7F0";
const HAND = '"Caveat Variable", "Segoe Print", cursive';
const DISPLAY = '"Caprasimo", Georgia, serif';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas is unavailable");
  return [c, ctx];
}

function fonts(): Promise<unknown> {
  const set = typeof document !== "undefined" ? document.fonts : undefined;
  if (!set) return Promise.resolve();
  return Promise.all([set.load(`600 30px ${HAND}`), set.load(`400 30px ${DISPLAY}`)]).catch(() => undefined);
}

/** Words broken into lines no wider than `width`, at most `max` lines (the last one cut with an ellipsis). */
export function wrapLines(measure: (text: string) => number, text: string, width: number, max: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\n+/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= width || !line) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    if (lines.length >= max) break;
  }
  if (lines.length > max) lines.length = max;
  const last = lines[max - 1];
  if (lines.length === max && last !== undefined && text.trim().length > lines.join(" ").length + 1) {
    lines[max - 1] = `${last.replace(/[\s,.;:]+$/, "")}…`;
  }
  return lines;
}

/** Draws once now and again when `ready` settles; the scene re-uploads the face then. */
function face(w: number, h: number, size: [number, number], draw: (ctx: CanvasRenderingContext2D) => void, extra?: Promise<unknown>): BoxItem {
  const [c, ctx] = canvas(w, h);
  draw(ctx);
  const ready = Promise.all([fonts(), extra]).then(() => draw(ctx));
  return { face: c, width: size[0], depth: size[1], ready };
}

function letter(object: Extract<GiftObject, { type: "letter" }>): BoxItem {
  return face(460, 340, [0.46, 0.34], (ctx) => {
    ctx.fillStyle = CORE;
    ctx.fillRect(0, 0, 460, 340);
    ctx.fillStyle = INK;
    ctx.font = `600 31px ${HAND}`;
    ctx.textBaseline = "alphabetic";
    const lines = wrapLines((t) => ctx.measureText(t).width, object.body, 380, 7);
    lines.forEach((line, i) => ctx.fillText(line, 40, 62 + i * 39));
    ctx.strokeStyle = "rgba(0,0,0,0.08)";
    ctx.lineWidth = 2;
    for (const y of [113, 226]) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(460, y);
      ctx.stroke();
    }
  });
}

function photos(object: Extract<GiftObject, { type: "photos" }>): BoxItem {
  const first = object.photos[0];
  const image = new Image();
  const loaded = new Promise<void>((resolve) => {
    image.onload = () => resolve();
    image.onerror = () => resolve();
  });
  if (first) image.src = GIFT_API.media(first.key);
  return face(
    300,
    350,
    [0.32, 0.37],
    (ctx) => {
      ctx.fillStyle = CORE;
      ctx.fillRect(0, 0, 300, 350);
      ctx.fillStyle = "#B9A58C";
      ctx.fillRect(18, 18, 264, 250);
      if (image.complete && image.naturalWidth > 0) {
        // Cover the window, cropping the longer side.
        const scale = Math.max(264 / image.naturalWidth, 250 / image.naturalHeight);
        const w = image.naturalWidth * scale;
        const h = image.naturalHeight * scale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(18, 18, 264, 250);
        ctx.clip();
        ctx.drawImage(image, 18 + (264 - w) / 2, 18 + (250 - h) / 2, w, h);
        ctx.restore();
      }
      ctx.fillStyle = INK;
      ctx.font = `600 28px ${HAND}`;
      const caption = wrapLines((t) => ctx.measureText(t).width, first?.caption || object.title || "", 256, 1)[0] ?? "";
      ctx.fillText(caption, 22, 312);
    },
    loaded,
  );
}

function coupons(object: Extract<GiftObject, { type: "coupons" }>): BoxItem {
  const count = object.promises.length;
  return face(240, 440, [0.24, 0.44], (ctx) => {
    ctx.fillStyle = "#C5283D";
    ctx.fillRect(0, 0, 240, 440);
    ctx.fillStyle = CORE;
    ctx.font = `400 26px ${DISPLAY}`;
    const title = wrapLines((t) => ctx.measureText(t).width, object.title, 204, 2);
    title.forEach((line, i) => ctx.fillText(line, 18, 42 + i * 30));
    const top = 42 + title.length * 30;
    const each = (440 - top - 14) / count;
    for (let i = 0; i < count; i++) {
      const y = top + i * each;
      ctx.fillStyle = CORE;
      ctx.fillRect(14, y, 212, each - 10);
      ctx.fillStyle = INK;
      ctx.font = `600 24px ${HAND}`;
      const promise = wrapLines((t) => ctx.measureText(t).width, object.promises[i] ?? "", 180, 1)[0] ?? "";
      ctx.fillText(promise, 26, y + Math.min(each - 10, 60) / 2 + 9);
      ctx.strokeStyle = "rgba(27,26,23,0.45)";
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(14, y + each - 5);
      ctx.lineTo(226, y + each - 5);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  });
}

function ticket(object: Extract<GiftObject, { type: "ticket" }>): BoxItem {
  return face(400, 210, [0.4, 0.21], (ctx) => {
    ctx.fillStyle = "#EFA72B";
    ctx.fillRect(0, 0, 400, 210);
    ctx.fillStyle = CORE;
    ctx.fillRect(14, 14, 272, 182);
    ctx.fillStyle = "#1C2A4A";
    ctx.font = `400 27px ${DISPLAY}`;
    const title = wrapLines((t) => ctx.measureText(t).width, object.title, 240, 3);
    title.forEach((line, i) => ctx.fillText(line, 30, 52 + i * 31));
    if (object.when) {
      ctx.fillStyle = "rgba(27,26,23,0.65)";
      ctx.font = "600 18px system-ui, sans-serif";
      ctx.fillText(object.when.slice(0, 26), 30, 176);
    }
    ctx.strokeStyle = "rgba(27,26,23,0.5)";
    ctx.setLineDash([7, 7]);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(300, 10);
    ctx.lineTo(300, 200);
    ctx.stroke();
    ctx.setLineDash([]);
    // The foil panel the code waits under.
    const foil = ctx.createLinearGradient(310, 0, 390, 210);
    foil.addColorStop(0, "#b9b2a6");
    foil.addColorStop(0.45, "#ece7dd");
    foil.addColorStop(1, "#a59d91");
    ctx.fillStyle = foil;
    ctx.fillRect(312, 40, 74, 130);
  });
}

function voice(object: Extract<GiftObject, { type: "voice" }>): BoxItem {
  return face(300, 300, [0.3, 0.3], (ctx) => {
    ctx.fillStyle = "#1C2A4A";
    ctx.fillRect(0, 0, 300, 300);
    ctx.strokeStyle = CORE;
    ctx.fillStyle = CORE;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(150, 120, 62, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(150, 120);
      ctx.rotate((i * Math.PI * 2) / 3);
      ctx.fillRect(-5, -52, 10, 30);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(150, 120, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `600 30px ${HAND}`;
    ctx.textAlign = "center";
    const title = wrapLines((t) => ctx.measureText(t).width, object.title || "A voice note", 250, 2);
    title.forEach((line, i) => ctx.fillText(line, 150, 232 + i * 32));
    ctx.textAlign = "start";
  });
}

/**
 * What lies in the box for this gift, in the gift's own order (the order
 * they rise in and lie on the table). Anything that cannot be drawn from
 * the gift falls back to a sample face.
 */
export function giftItems(gift: Gift): BoxItem[] {
  const samples = sampleItems();
  const fallback = (i: number) => samples[i % samples.length] as BoxItem;
  return gift.objects.map((object, i) => {
    try {
      switch (object.type) {
        case "letter":
          return letter(object);
        case "photos":
          return photos(object);
        case "coupons":
          return coupons(object);
        case "ticket":
          return ticket(object);
        case "voice":
          return voice(object);
        default:
          return fallback(i);
      }
    } catch {
      return fallback(i);
    }
  });
}
