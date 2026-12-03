// Helpers for recording the real app: a GPU-backed browser, a visible pointer
// that moves like a hand, and frame capture through the DevTools screencast.
// Nothing here changes the app; the pointer is an overlay drawn on top of it.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

export const APP = process.env.HANDSEL_URL ?? "http://localhost:5273";

/** Headless Chrome with the real GPU (ANGLE on Direct3D 11). Checked: WebGL reports the NVIDIA GPU. */
export async function launch() {
  return chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--autoplay-policy=no-user-gesture-required"],
  });
}

/**
 * A context whose pages are `w`×`h` CSS pixels drawn at `scale`, so a 1440×810
 * page at 4/3 fills 1920×1080 device pixels: text and parcel are crisp and
 * large enough to read in a video.
 */
export async function newContext(browser, { w = 1440, h = 810, scale = 4 / 3 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, colorScheme: "dark" });
  await ctx.addInitScript(cursorOverlay);
  return ctx;
}

/** Runs in every page: a soft arrow that follows the mouse and dips when pressed. */
function cursorOverlay() {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="36" viewBox="0 0 30 36"><path d="M3 2 L3 28 L9.5 22 L14 33 L18.5 31 L14 20.5 L23 20.5 Z" fill="#fbf7f0" stroke="#1b1a17" stroke-width="2" stroke-linejoin="round"/></svg>';
  const add = () => {
    if (document.getElementById("__demo-cursor")) return;
    const el = document.createElement("div");
    el.id = "__demo-cursor";
    el.innerHTML = svg;
    Object.assign(el.style, {
      position: "fixed", left: "0", top: "0", width: "30px", height: "36px", zIndex: "2147483647",
      pointerEvents: "none", transform: "translate(-100px,-100px)", transformOrigin: "3px 2px",
      filter: "drop-shadow(0 3px 4px rgba(0,0,0,.45))", transition: "scale 90ms ease-out",
    });
    document.documentElement.appendChild(el);
    let x = -100, y = -100;
    const place = () => (el.style.transform = `translate(${x - 3}px,${y - 2}px)`);
    addEventListener("pointermove", (e) => { x = e.clientX; y = e.clientY; place(); }, true);
    addEventListener("pointerdown", () => (el.style.scale = "0.86"), true);
    addEventListener("pointerup", () => (el.style.scale = "1"), true);
    window.__demoCursor = (nx, ny) => { x = nx; y = ny; place(); };
  };
  if (document.documentElement) add();
  document.addEventListener("DOMContentLoaded", add);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { sleep };

/** Where the pointer is, per page, so moves start from the last spot. */
const where = new WeakMap();

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Glide the pointer to (x, y) over `ms`, about 60 moves a second, on a slight curve. */
export async function moveTo(page, x, y, ms = 600) {
  const from = where.get(page) ?? { x: x - 220, y: y + 160 };
  const steps = Math.max(2, Math.round(ms / 16));
  const bend = (Math.hypot(x - from.x, y - from.y) / 8) * (from.x < x ? 1 : -1);
  const t0 = Date.now();
  for (let i = 1; i <= steps; i++) {
    const t = ease(i / steps);
    const arc = Math.sin(Math.PI * t) * bend;
    const px = from.x + (x - from.x) * t;
    const py = from.y + (y - from.y) * t - arc * 0.35;
    await page.mouse.move(px, py);
    const due = t0 + (i * ms) / steps;
    const wait = due - Date.now();
    if (wait > 0) await sleep(wait);
  }
  where.set(page, { x, y });
}

export async function center(locator) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  if (!b) throw new Error("no box for " + locator);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Move to an element and click it the way a person does. */
export async function click(page, locator, { ms = 650, hold = 90, dx = 0, dy = 0 } = {}) {
  const c = await center(locator);
  await moveTo(page, c.x + dx, c.y + dy, ms);
  await sleep(120);
  await page.mouse.down();
  await sleep(hold);
  await page.mouse.up();
}

/** Click a field and type into it at a steady, human pace. */
export async function type(page, locator, text, { cps = 14, ms = 600 } = {}) {
  await click(page, locator, { ms });
  await sleep(150);
  for (const ch of text) {
    await page.keyboard.type(ch);
    await sleep(1000 / cps * (ch === " " ? 1.4 : 0.7 + Math.random() * 0.6));
  }
}

/** Press, follow a path of points (each with its own duration), release. */
export async function drag(page, points, { first = 500 } = {}) {
  const [p0, ...rest] = points;
  await moveTo(page, p0.x, p0.y, first);
  await sleep(140);
  await page.mouse.down();
  for (const p of rest) await moveTo(page, p.x, p.y, p.ms ?? 300);
  await sleep(60);
  await page.mouse.up();
}

/**
 * Records a page through the DevTools screencast: JPEG frames as the
 * compositor draws them, each with its own timestamp. `marks` are named
 * moments on the same clock, for the edit.
 */
export class Recorder {
  constructor(page, dir) {
    this.page = page;
    this.dir = dir;
    this.frames = [];
    this.marks = {};
  }
  async start() {
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(this.dir, "f"), { recursive: true });
    this.cdp = await this.page.context().newCDPSession(this.page);
    this.cdp.on("Page.screencastFrame", (f) => {
      const n = this.frames.length;
      const file = `f/${String(n).padStart(6, "0")}.jpg`;
      fs.writeFileSync(path.join(this.dir, file), Buffer.from(f.data, "base64"));
      this.frames.push({ t: f.metadata.timestamp, file });
      this.cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    });
    await this.cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
    this.t0 = Date.now() / 1000;
    this.mark("start");
  }
  /** A named moment, in seconds on the frames' clock (wall time). */
  mark(name) {
    this.marks[name] = Date.now() / 1000;
    console.log(`  mark ${name}`);
  }
  async stop() {
    this.mark("end");
    await sleep(300);
    await this.cdp.send("Page.stopScreencast").catch(() => {});
    fs.writeFileSync(path.join(this.dir, "take.json"), JSON.stringify({ frames: this.frames, marks: this.marks }, null, 1));
    console.log(`  ${this.frames.length} frames in ${(this.frames.at(-1).t - this.frames[0].t).toFixed(1)} s → ${this.dir}`);
  }
}
