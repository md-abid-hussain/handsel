// Draws the title card, end card, captions and window labels as 1920×1080
// PNGs, in the app's own fonts (Caprasimo, Hanken Grotesk, Caveat) and
// colours, with public/logo.svg. Output: out/cards/.
//
//   node cards.mjs
//   HANDSEL_ADDRESS=handsel.example node cards.mjs   (the address on the end card)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const OUT = path.join(HERE, "out", "cards");
/** Shown on the end card. Not final: change it here or with HANDSEL_ADDRESS. */
export const ADDRESS = process.env.HANDSEL_ADDRESS ?? "handsel-gift.netlify.app";

/** The project's installed fonts, found by walking up to a node_modules that has them. */
function fontDir(pkg) {
  for (let dir = ROOT; ; dir = path.dirname(dir)) {
    const p = path.join(dir, "node_modules", pkg, "files");
    if (fs.existsSync(p)) return p;
    if (path.dirname(dir) === dir) throw new Error(`${pkg} not installed; run npm ci at the project root`);
  }
}
// Embedded, since a page made with setContent may not load file:// fonts.
const url = (p) => `data:font/woff2;base64,${fs.readFileSync(p).toString("base64")}`;
export const FONTS = `
@font-face { font-family: Caprasimo; src: url(${url(path.join(fontDir("@fontsource/caprasimo"), "caprasimo-latin-400-normal.woff2"))}); }
@font-face { font-family: Hanken; font-weight: 100 900; src: url(${url(path.join(fontDir("@fontsource-variable/hanken-grotesk"), "hanken-grotesk-latin-wght-normal.woff2"))}); }
@font-face { font-family: Caveat; font-weight: 400 700; src: url(${url(path.join(fontDir("@fontsource-variable/caveat"), "caveat-latin-wght-normal.woff2"))}); }
`;
export const LOGO = fs.readFileSync(path.join(ROOT, "public", "logo.svg"), "utf8");

// The app's palette (src/styles/index.css).
export const C = { felt: "#0e3a35", feltLit: "#1a5d54", feltDeep: "#082724", cream: "#f5ebdd", core: "#fbf7f0", marigold: "#efa72b", ink: "#1b1a17" };

const BASE = `
${FONTS}
* { box-sizing: border-box; margin: 0; }
html, body { width: 1920px; height: 1080px; background: transparent; overflow: hidden; }
body { font-family: Hanken, sans-serif; color: ${C.cream}; -webkit-font-smoothing: antialiased; }
.felt { position: absolute; inset: 0; background:
  radial-gradient(ellipse 70% 60% at 50% 45%, ${C.feltLit} 0%, ${C.felt} 55%, ${C.feltDeep} 100%); }
.felt::after { content: ""; position: absolute; inset: 0; opacity: .22; mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='240' height='240' filter='url(%23n)'/></svg>"); }
.glow { position: absolute; border-radius: 50%; filter: blur(30px); opacity: .35; }
`;

const lights = [
  [260, 150, 90, "#efa72b"], [520, 110, 60, "#f3a9b6"], [1420, 140, 80, "#efa72b"], [1690, 210, 70, "#fbf7f0"],
  [180, 860, 70, "#c5283d"], [1760, 900, 90, "#efa72b"], [980, 70, 50, "#fbf7f0"],
].map(([x, y, r, c]) => `<div class="glow" style="left:${x}px;top:${y}px;width:${r * 2}px;height:${r * 2}px;background:${c}"></div>`).join("");

function titleCard() {
  return `<style>${BASE}
  .logo { position: absolute; left: 50%; top: 50%; width: 1120px; transform: translate(-50%, -54%); filter: drop-shadow(0 18px 30px rgba(0,0,0,.35)); }
  .logo svg { width: 100%; height: auto; }
  </style><div class="felt"></div>${lights}<div class="logo">${recolourLogo(LOGO)}</div>`;
}

function endCard() {
  return `<style>${BASE}
  .logo { position: absolute; left: 50%; top: 40%; width: 1000px; transform: translate(-50%, -50%); filter: drop-shadow(0 18px 30px rgba(0,0,0,.35)); }
  .logo svg { width: 100%; height: auto; }
  .addr { position: absolute; left: 0; right: 0; top: 690px; text-align: center; font-weight: 600; font-size: 46px; letter-spacing: .01em; color: ${C.core}; }
  .made { position: absolute; left: 0; right: 0; top: 770px; text-align: center; font-size: 30px; color: ${C.cream}; opacity: .78; }
  </style><div class="felt"></div>${lights}<div class="logo">${recolourLogo(LOGO)}</div>
  ${ADDRESS ? `<div class="addr">${ADDRESS}</div>` : ""}<div class="made">Made for Netlify Unwrapped 2026 · runs on Netlify Server</div>`;
}

/** The logo's word is dark felt for light pages; on the felt cards it is cream. */
export function recolourLogo(svg) {
  return svg.replace('fill="#082724"', `fill="${C.core}"`).replace(/width="1500" height="400"/, "");
}

function caption(text) {
  return `<style>${BASE}
  .cap { position: absolute; left: 50%; bottom: 64px; transform: translateX(-50%); max-width: 1500px; width: max-content;
    padding: 18px 34px 20px; border-radius: 22px; background: rgba(8, 39, 36, .82); box-shadow: 0 10px 30px rgba(0,0,0,.35);
    font-weight: 600; font-size: 44px; line-height: 1.28; text-align: center; color: ${C.core}; text-wrap: balance; }
  </style><div class="cap">${text}</div>`;
}

function label(text, x) {
  return `<style>${BASE}
  .lab { position: absolute; top: 26px; left: ${x}px; transform: translateX(-50%); padding: 10px 22px; border-radius: 999px;
    background: ${C.core}; color: ${C.ink}; font-weight: 700; font-size: 30px; box-shadow: 0 6px 18px rgba(0,0,0,.35); }
  .lab b { font-family: Caveat; font-weight: 700; font-size: 38px; color: #c5283d; margin-left: 4px; }
  </style><div class="lab">${text}</div>`;
}

function serverNote() {
  return `<style>${BASE}
  .note { position: absolute; left: 50%; top: 842px; transform: translateX(-50%); padding: 14px 28px; border-radius: 18px;
    background: ${C.marigold}; color: ${C.ink}; font-weight: 700; font-size: 32px; box-shadow: 0 10px 28px rgba(0,0,0,.4); text-align: center; }
  .note span { display: block; font-weight: 500; font-size: 24px; margin-top: 2px; }
  </style><div class="note">One Netlify Server process<span>a live room per gift · drafts · codes held back</span></div>`;
}

export async function renderCards() {
  fs.mkdirSync(path.join(OUT, "captions"), { recursive: true });
  const caps = JSON.parse(fs.readFileSync(path.join(HERE, "captions.json"), "utf8"));
  const jobs = [
    ["title.png", titleCard(), false],
    ["end.png", endCard(), false],
    ["label-left.png", label("Maya opens it", 480), true],
    ["label-right.png", label("Sam's page", 1440), true],
    ["server-note.png", serverNote(), true],
  ];
  let n = 0;
  for (const line of caps.lines) for (const c of line.chunks) jobs.push([`captions/${String(n++).padStart(2, "0")}.png`, caption(c.text), true]);

  const b = await launch();
  const page = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  for (const [file, html, clear] of jobs) {
    await page.setContent(`<!doctype html><html><body>${html}</body></html>`);
    await page.evaluate(async () => { await document.fonts.ready; if (![...document.fonts].every((f) => f.status !== "error")) throw new Error("a font failed"); });
    // Balanced caption lines leave the box wider than its text: fit it to the longest line, once the font is in.
    await page.evaluate(() => {
      const cap = document.querySelector(".cap");
      if (!cap) return;
      const r = document.createRange();
      r.selectNodeContents(cap.firstChild);
      const w = Math.max(...[...r.getClientRects()].map((x) => x.width));
      cap.style.width = `${Math.ceil(w + 70)}px`;
    });
    await page.screenshot({ path: path.join(OUT, file), omitBackground: clear });
  }
  await b.close();
  console.log(`${jobs.length} cards → ${OUT}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await renderCards();
