// Assembles the demo video from the recorded takes.
//
//   node assemble.mjs                 → out/handsel-demo.mp4 and out/handsel-unwrap-loop.webp
//   node assemble.mjs --frames 12,40  → stills at those seconds in out/check/, for checking
//
// Pictures: every output frame is composed in a browser page (felt backdrop,
// the app's window with rounded corners and shadow, eased zooms, animated
// captions, callouts and cards in the app's fonts) and piped to ffmpeg at
// 60 fps. Each window shows the recorded frame of the real app that was on
// screen at that moment; nothing in a window is drawn by this script.
// Sound: narration lines placed per captions.json, normalised; the music bed
// and the app's own sounds ducked under the voice.
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import ffmpegPath from "ffmpeg-static";
import { launch } from "./lib.mjs";
import { FONTS, LOGO, C, recolourLogo, ADDRESS } from "./cards.mjs";
import { SHOTS, CALLOUTS, LENGTH, SOUNDS, LOOP, bindLive } from "./timeline.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "out");
const FPS = 60;
const CAPS = JSON.parse(fs.readFileSync(path.join(HERE, "captions.json"), "utf8"));

/* ---------- takes: frames and marks on one wall clock ---------- */

const takes = {};
export function take(name) {
  if (!takes[name]) {
    const j = JSON.parse(fs.readFileSync(path.join(OUT, "takes", name, "take.json"), "utf8"));
    takes[name] = { name, frames: j.frames, marks: j.marks, times: j.frames.map((f) => f.t) };
  }
  return takes[name];
}
/** The frame on screen at wall time `t`: the last one drawn at or before it. */
function frameAt(tk, t) {
  const a = tk.times;
  let lo = 0, hi = a.length - 1;
  if (t <= a[0]) return tk.frames[0].file;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (a[mid] <= t) lo = mid; else hi = mid - 1;
  }
  return tk.frames[lo].file;
}

bindLive(take);

/* ---------- easing and keyframes ---------- */

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
/** Value of eased keyframes [{at (seconds into the shot), ...props}] at time u. */
function keyed(keys, u, prop, dflt) {
  const ks = keys.filter((k) => k[prop] !== undefined);
  if (!ks.length) return dflt;
  if (u <= ks[0].at) return ks[0][prop];
  for (let i = 1; i < ks.length; i++) {
    if (u <= ks[i].at) {
      const p = ease((u - ks[i - 1].at) / (ks[i].at - ks[i - 1].at || 1));
      return ks[i - 1][prop] + (ks[i][prop] - ks[i - 1][prop]) * p;
    }
  }
  return ks.at(-1)[prop];
}

/* ---------- one frame's state ---------- */

/**
 * A shot plays pieces of a take back to back: `pieces` are
 * [{ take, from: [mark, offset], dur, speed }]. Its camera is `cam`
 * keyframes in seconds from the shot's start: win (0 floating, 1 full
 * frame), z (zoom), fx, fy (the point to look at, 0..1 of the window).
 */
function sourceAt(pieces, u) {
  let acc = 0;
  for (const p of pieces) {
    const len = p.dur;
    if (u < acc + len || p === pieces.at(-1)) {
      const tk = take(p.take);
      const t0 = tk.marks[p.from[0]] + (p.from[1] ?? 0);
      return { take: p.take, file: frameAt(tk, t0 + (u - acc) * (p.speed ?? 1)) };
    }
    acc += len;
  }
}

function state(t, { captions = true } = {}) {
  const layers = [];
  for (const s of SHOTS) {
    const fadeIn = s.fade ?? 0.35;
    if (t < s.start || t >= s.end + (SHOTS[SHOTS.indexOf(s) + 1]?.fade ?? 0.35)) continue;
    const u = t - s.start;
    const opacity = clamp(u / fadeIn);
    const cam = s.cam ?? [{ at: 0 }];
    const view = (keys) => ({ win: keyed(keys, u, "win", 0), z: keyed(keys, u, "z", 1), fx: keyed(keys, u, "fx", 0.5), fy: keyed(keys, u, "fy", 0.5) });
    if (s.kind === "single") layers.push({ kind: "single", opacity, ...view(cam), src: sourceAt(s.pieces, u) });
    else if (s.kind === "dual") {
      const at = s.clock(u); // wall time shared by both recordings
      layers.push({
        kind: "dual", opacity,
        left: { ...view(s.camLeft ?? []), file: frameAt(take(s.left), at), take: s.left },
        right: { ...view(s.camRight ?? []), file: frameAt(take(s.right), at), take: s.right },
        labels: clamp((u - 0.2) / 0.4),
        note: s.note ? clamp((u - s.note[0]) / 0.45) * (1 - clamp((u - s.note[1]) / 0.35)) : 0,
      });
    } else layers.push({ kind: s.kind, opacity, u });
  }
  // Captions: each chunk from its word timings, shifted to where its line sits.
  let caption = null;
  for (const line of CAPS.lines) for (const c of line.chunks) {
    const a = line.at + (c.from - line.from), b = line.at + (c.to - line.from) + 0.25;
    if (t >= a - 0.12 && t < b + 0.2) caption = { text: c.text, p: clamp((t - a + 0.12) / 0.28) * (1 - clamp((t - b) / 0.2)) };
  }
  const callouts = CALLOUTS.map((c) => ({ ...c, p: clamp((t - c.at) / 0.4) * (1 - clamp((t - c.until) / 0.3)) })).filter((c) => c.p > 0);
  return captions ? { t, layers, caption, callouts } : { t, layers, caption: null, callouts: [] };
}

/* ---------- the page that draws a frame ---------- */

function sceneHtml() {
  return `<!doctype html><html><head><style>${FONTS}
  * { box-sizing: border-box; margin: 0; }
  html, body { width: 1920px; height: 1080px; overflow: hidden; background: ${C.feltDeep}; }
  body { font-family: Hanken, sans-serif; color: ${C.cream}; -webkit-font-smoothing: antialiased; }
  #bg { position: absolute; inset: 0; background: radial-gradient(ellipse 75% 65% at 50% 42%, ${C.feltLit} 0%, ${C.felt} 52%, ${C.feltDeep} 100%); }
  #bg::after { content: ""; position: absolute; inset: 0; opacity: .2; mix-blend-mode: overlay;
    background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='240' height='240' filter='url(%23n)'/></svg>"); }
  .glow { position: absolute; border-radius: 50%; filter: blur(34px); opacity: .28; }
  .layer { position: absolute; inset: 0; }
  .win { position: absolute; overflow: hidden; background: #000; box-shadow: 0 34px 90px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255,.07); }
  .win img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; transform-origin: 0 0; }
  .lab { position: absolute; top: 34px; transform: translateX(-50%); padding: 9px 22px; border-radius: 999px; background: ${C.core}; color: ${C.ink};
    font-weight: 700; font-size: 27px; box-shadow: 0 6px 18px rgba(0,0,0,.35); white-space: nowrap; }
  .lab i { display: inline-block; width: 11px; height: 11px; border-radius: 50%; margin-right: 10px; vertical-align: 2px; }
  .note { position: absolute; left: 50%; top: 16px; transform: translateX(-50%); padding: 12px 28px 14px; border-radius: 18px; background: ${C.marigold}; color: ${C.ink};
    font-weight: 800; font-size: 27px; text-align: center; box-shadow: 0 14px 34px rgba(0,0,0,.45); white-space: nowrap; }
  .note span { display: block; font-weight: 500; font-size: 20px; margin-top: 3px; }
  #cap { position: absolute; left: 50%; bottom: 58px; max-width: 1500px; padding: 17px 34px 19px; border-radius: 22px; background: rgba(8,39,36,.86);
    box-shadow: 0 10px 30px rgba(0,0,0,.35); font-weight: 600; font-size: 43px; line-height: 1.27; text-align: center; color: ${C.core}; text-wrap: balance; }
  .call { position: absolute; padding: 12px 22px 13px 20px; border-radius: 16px; background: ${C.core}; color: ${C.ink}; font-weight: 700; font-size: 27px;
    box-shadow: 0 12px 30px rgba(0,0,0,.4); white-space: nowrap; }
  .call::before { content: ""; display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: ${C.marigold}; margin-right: 12px; vertical-align: 2px; box-shadow: 0 0 0 5px rgba(239,167,43,.25); }
  .card { position: absolute; inset: 0; }
  .card .logo { position: absolute; left: 50%; width: 1080px; transform: translate(-50%, -50%); filter: drop-shadow(0 18px 30px rgba(0,0,0,.35)); }
  .card .logo svg { width: 100%; height: auto; overflow: visible; }
  .card .logo svg > svg { transform-box: fill-box; transform-origin: 50% 80%; }
  .card .addr { position: absolute; left: 0; right: 0; top: 700px; text-align: center; font-weight: 600; font-size: 46px; color: ${C.core}; }
  .card .made { position: absolute; left: 0; right: 0; text-align: center; font-size: 30px; color: ${C.cream}; }
  </style></head><body>
  <div id="bg"></div><div id="lights"></div><div id="stage"></div><div id="calls"></div><div id="cap"></div>
  <script>
  const LOGO = ${JSON.stringify(recolourLogo(LOGO))};
  const ADDRESS = ${JSON.stringify(ADDRESS)};
  const lights = [[260,150,90,"#efa72b"],[520,110,60,"#f3a9b6"],[1420,140,80,"#efa72b"],[1690,210,70,"#fbf7f0"],[180,860,70,"#c5283d"],[1760,900,90,"#efa72b"],[980,70,50,"#fbf7f0"]];
  document.getElementById("lights").innerHTML = lights.map(([x,y,r,c],i) => '<div class="glow" data-i="'+i+'" style="left:'+x+'px;top:'+y+'px;width:'+(r*2)+'px;height:'+(r*2)+'px;background:'+c+'"></div>').join("");
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const back = (x) => { x = clamp(x); const c = 1.4; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const imgs = new Map();
  async function img(file) {
    let el = imgs.get(file);
    if (!el) { el = new Image(); el.src = "http://demo.local/" + file; imgs.set(file, el); if (imgs.size > 40) { const k = imgs.keys().next().value; imgs.delete(k); } }
    await el.decode().catch(() => {});
    return el;
  }
  /** Place a recorded frame in a window at rect r, zoomed to z around (fx, fy) without showing past its edges. */
  async function windowEl(file, r, v, radius) {
    const w = document.createElement("div"); w.className = "win";
    Object.assign(w.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px", borderRadius: radius + "px" });
    const im = (await img(file)).cloneNode();
    const z = v.z;
    const tx = clamp(r.w / 2 - v.fx * r.w * z, r.w - r.w * z, 0), ty = clamp(r.h / 2 - v.fy * r.h * z, r.h - r.h * z, 0);
    im.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + z + ")";
    w.appendChild(im);
    return w;
  }
  const lerp = (a, b, p) => a + (b - a) * p;
  function card(kind, u) {
    const d = document.createElement("div"); d.className = "card";
    d.innerHTML = '<div class="logo">' + LOGO + "</div>" + (kind === "end" ? (ADDRESS ? '<div class="addr">' + ADDRESS + "</div>" : "") + '<div class="made">Made for Netlify Unwrapped 2026 · runs on Netlify Server</div>' : "");
    const logo = d.querySelector(".logo");
    logo.style.top = (kind === "end" ? 430 : 520) + "px";
    const svg = logo.querySelector("svg");
    const icon = svg.querySelector(":scope > svg"), [word, tag] = svg.querySelectorAll(":scope > path");
    const pi = back(u / 0.55), pw = easeOut((u - 0.15) / 0.5), pt = easeOut((u - 0.45) / 0.6);
    icon.style.transform = "translateY(" + lerp(-60, 0, easeOut(u / 0.5)) + "px) scale(" + lerp(0.6, 1, pi) + ") rotate(" + lerp(-10, 0, pi) + "deg)";
    icon.style.opacity = clamp(u / 0.25);
    word.style.opacity = pw; word.style.transform = "translateX(" + lerp(26, 0, pw) + "px)";
    tag.style.clipPath = "inset(-20% " + lerp(100, -5, pt) + "% -20% -5%)";
    logo.style.scale = String(1 + u * 0.012);
    const made = d.querySelector(".made");
    if (made) { made.style.top = (ADDRESS ? 790 : 720) + "px"; made.style.opacity = 0.8 * easeOut((u - 0.9) / 0.6); }
    const addr = d.querySelector(".addr");
    if (addr) addr.style.opacity = easeOut((u - 0.7) / 0.6);
    return d;
  }
  window.draw = async (s) => {
    document.querySelectorAll(".glow").forEach((g, i) => { g.style.transform = "translate(" + Math.sin(s.t * 0.13 + i) * 18 + "px," + Math.cos(s.t * 0.11 + i * 2) * 12 + "px)"; });
    const stage = document.getElementById("stage"); const frag = [];
    for (const L of s.layers) {
      const box = document.createElement("div"); box.className = "layer"; box.style.opacity = L.opacity;
      if (L.kind === "single") {
        const W = lerp(1632, 1920, L.win), H = W * 9 / 16, R = lerp(22, 0, L.win);
        const r = { x: (1920 - W) / 2, y: lerp(40, 0, L.win) + (lerp(1000, 1080, L.win) - H) / 2, w: W, h: H };
        box.appendChild(await windowEl(L.src.take + "/" + L.src.file, r, L, R));
      } else if (L.kind === "dual") {
        const w = 740, h = 832, gap = 64, y = 108, x0 = (1920 - 2 * w - gap) / 2;
        box.appendChild(await windowEl(L.left.take + "/" + L.left.file, { x: x0, y, w, h }, L.left, 20));
        box.appendChild(await windowEl(L.right.take + "/" + L.right.file, { x: x0 + w + gap, y, w, h }, L.right, 20));
        for (const [txt, cx, col] of [["Maya's screen", x0 + w / 2, "${"#c5283d"}"], ["Sam's page", x0 + w * 1.5 + gap, "${C.marigold}"]]) {
          const lab = document.createElement("div"); lab.className = "lab"; lab.innerHTML = '<i style="background:' + col + '"></i>' + txt;
          lab.style.left = cx + "px"; lab.style.opacity = L.labels; lab.style.marginTop = (1 - L.labels) * -14 + "px"; box.appendChild(lab);
        }
        if (L.note > 0) {
          const n = document.createElement("div"); n.className = "note";
          n.innerHTML = "One Netlify Server process<span>a live room per gift · the draft · the present's code</span>";
          n.style.opacity = L.note; n.style.scale = String(0.92 + 0.08 * easeOut(L.note)); box.appendChild(n);
        }
      } else box.appendChild(card(L.kind, L.u));
      frag.push(box);
    }
    stage.replaceChildren(...frag);
    const cap = document.getElementById("cap");
    if (s.caption) {
      if (cap.dataset.text !== s.caption.text) {
        cap.dataset.text = s.caption.text; cap.textContent = s.caption.text; cap.style.width = "max-content";
        const r = document.createRange(); r.selectNodeContents(cap.firstChild);
        cap.style.width = Math.ceil(Math.max(...[...r.getClientRects()].map((x) => x.width)) + 70) + "px";
      }
      const p = easeOut(s.caption.p);
      cap.style.opacity = p; cap.style.transform = "translate(-50%," + (1 - p) * 16 + "px)";
    } else cap.style.opacity = 0;
    document.getElementById("calls").innerHTML = s.callouts.map((c) => {
      const p = easeOut(c.p);
      return '<div class="call" style="left:' + c.x + 'px;top:' + c.y + 'px;opacity:' + p + ';transform:translateY(' + (1 - p) * 12 + 'px) scale(' + (0.94 + 0.06 * p) + ')">' + c.text + "</div>";
    }).join("");
  };
  </script></body></html>`;
}

async function openScene() {
  const b = await launch();
  const page = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.route("http://demo.local/**", (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
    route.fulfill({ path: path.join(OUT, "takes", rel), contentType: "image/jpeg" });
  });
  await page.setContent(sceneHtml());
  await page.evaluate(() => document.fonts.ready);
  return { b, page };
}

async function renderVideo(file, { from = 0, to = LENGTH, captions = true } = {}) {
  const { b, page } = await openScene();
  const ff = spawn(ffmpegPath, ["-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-r", String(FPS), "-movflags", "+faststart", file], { stdio: ["pipe", "inherit", "inherit"] });
  const n = Math.round((to - from) * FPS);
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    await page.evaluate((s) => window.draw(s), state(from + i / FPS, { captions }));
    const jpg = await page.screenshot({ type: "jpeg", quality: 94 });
    if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once("drain", r));
    if (i % 300 === 0) console.log(`  frame ${i}/${n}  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  await b.close();
}

async function stills(times) {
  const { b, page } = await openScene();
  fs.mkdirSync(path.join(OUT, "check"), { recursive: true });
  for (const t of times) {
    await page.evaluate((s) => window.draw(s), state(t));
    await page.screenshot({ path: path.join(OUT, "check", `t${t.toFixed(2).padStart(6, "0")}.jpg`), type: "jpeg", quality: 90 });
  }
  await b.close();
}

/* ---------- sound ---------- */

const AUDIO = path.join(OUT, "audio");
const APP_AUDIO = path.resolve(HERE, "..", "public", "audio");
const ff = (args) => execFileSync(ffmpegPath, ["-hide_banner", "-y", ...args], { stdio: ["ignore", "pipe", "pipe"] });
function measure(file) {
  const r = spawnSyncText(["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const s = r.slice(r.lastIndexOf("Summary:"));
  return { I: +s.match(/I:\s+(-?[\d.]+) LUFS/)[1], peak: +s.match(/Peak:\s+(-?[\d.]+) dBFS/)[1] };
}
/** ffmpeg's report (it writes to stderr). */
function spawnSyncText(args) {
  return spawnSync(ffmpegPath, args, { encoding: "utf8", maxBuffer: 64 << 20 }).stderr;
}


function buildAudio(file) {
  const L = LENGTH;
  // 1. Narration bus: every line at its place.
  const inputs = [];
  const parts = [];
  CAPS.lines.forEach((line, i) => {
    inputs.push("-i", path.join(AUDIO, `narration-${line.part}.mp3`));
    const a = Math.max(0, line.from - 0.04), b = line.to + 0.3;
    parts.push(`[${i}:a]atrim=${a}:${b},asetpts=N/SR/TB,afade=t=in:d=0.02,afade=t=out:st=${b - a - 0.08}:d=0.08,adelay=${Math.round((line.at - (line.from - a)) * 1000)}:all=1[n${i}]`);
  });
  const nLines = CAPS.lines.length;
  const voiceRaw = path.join(OUT, "voice-raw.wav");
  ff([...inputs, "-filter_complex", `${parts.join(";")};${CAPS.lines.map((_, i) => `[n${i}]`).join("")}amix=inputs=${nLines}:normalize=0,apad=whole_dur=${L},atrim=0:${L}[v]`, "-map", "[v]", "-ar", "48000", "-ac", "2", voiceRaw]);
  // Normalise the voice to -16 LUFS integrated (measured over speech).
  const v0 = measure(voiceRaw);
  const vGain = -16 - v0.I;
  const voice = path.join(OUT, "voice.wav");
  ff(["-i", voiceRaw, "-af", `volume=${vGain.toFixed(2)}dB,alimiter=limit=0.89:attack=2:release=40:level=disabled`, voice]);

  // 2. Bed: music plus the app's sounds, ducked under the voice.
  const bedIn = ["-i", path.join(AUDIO, "music.mp3")];
  const bedParts = [`[0:a]atrim=0:${L + 1},asetpts=N/SR/TB,volume=VOLMUSIC,afade=t=in:d=2.5,afade=t=out:st=${L - 3.5}:d=3.5[m]`];
  SOUNDS.forEach((s, i) => {
    bedIn.push("-i", path.join(APP_AUDIO, s.file));
    bedParts.push(`[${i + 1}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${s.gain}dB,adelay=${Math.round(s.at * 1000)}:all=1[s${i}]`);
  });
  const bedRaw = path.join(OUT, "bed-raw.wav");
  const musicOnly = path.join(OUT, "music-only.wav");
  // Music level: measured alone, set 19.5 dB under the voice before ducking (ducking takes a few dB more under speech).
  ff(["-i", path.join(AUDIO, "music.mp3"), "-af", `atrim=0:${L}`, "-ar", "48000", musicOnly]);
  const m0 = measure(musicOnly);
  const musicGain = (-16 - 19.5) - m0.I;
  const graph = bedParts.join(";").replace("VOLMUSIC", `${musicGain.toFixed(2)}dB`) + `;[m]${SOUNDS.map((_, i) => `[s${i}]`).join("")}amix=inputs=${SOUNDS.length + 1}:normalize=0,aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${L},atrim=0:${L}[b]`;
  ff([...bedIn, "-filter_complex", graph, "-map", "[b]", bedRaw]);

  // 3. Duck the bed under the voice and mix.
  const mix = path.join(OUT, "mix.wav");
  ff(["-i", voice, "-i", bedRaw, "-filter_complex",
    "[0:a]asplit=2[v][key];[1:a][key]sidechaincompress=threshold=0.05:ratio=2:attack=80:release=800:makeup=1[bd];[v][bd]amix=inputs=2:normalize=0,alimiter=limit=0.85:attack=3:release=50:level=disabled,afade=t=in:d=0.4,afade=t=out:st=" + (L - 1.2) + ":d=1.2[o]",
    "-map", "[o]", "-ar", "48000", mix]);
  // Keep the ducked bed alone too, for the report.
  const bedDucked = path.join(OUT, "bed-ducked.wav");
  ff(["-i", voice, "-i", bedRaw, "-filter_complex", "[1:a][0:a]sidechaincompress=threshold=0.05:ratio=2:attack=80:release=800:makeup=1[bd]", "-map", "[bd]", bedDucked]);
  ff(["-i", mix, "-c:a", "aac", "-b:a", "192k", file]);
  return { voice, bedDucked, mix };
}

/** Levels: voice and bed integrated, bed under speech and in the gaps, true peak of the mix. */
function report(files) {
  const speech = [], gaps = [];
  let last = 0;
  for (const line of CAPS.lines) {
    const a = line.at, b = line.at + (line.to - line.from);
    if (a - last > 0.6) gaps.push([last + 0.2, a - 0.2]);
    speech.push([a, b]);
    last = b;
  }
  const seg = (f, [a, b]) => spawnSyncText(["-hide_banner", "-nostats", "-ss", String(a), "-t", String(b - a), "-i", f, "-af", "ebur128", "-f", "null", "-"]);
  const lufs = (txt) => +txt.slice(txt.lastIndexOf("Summary:")).match(/I:\s+(-?[\d.]+) LUFS/)[1];
  const avg = (xs) => 10 * Math.log10(xs.reduce((s, [d, v]) => s + d * Math.pow(10, v / 10), 0) / xs.reduce((s, [d]) => s + d, 0));
  const under = (ranges) => avg(ranges.map((r) => [r[1] - r[0], lufs(seg(files.bedDucked, r))]).filter(([, v]) => Number.isFinite(v)));
  const voiceSpeech = avg(speech.map((r) => [r[1] - r[0], lufs(seg(files.voice, r))]));
  const out = {
    voice_integrated_LUFS: measure(files.voice).I,
    mix_integrated_LUFS: measure(files.mix).I,
    mix_true_peak_dBTP: measure(files.mix).peak,
    voice_during_speech_LUFS: +voiceSpeech.toFixed(1),
    bed_during_speech_LUFS: +under(speech).toFixed(1),
    bed_in_gaps_LUFS: +under(gaps).toFixed(1),
  };
  out.bed_below_voice_during_speech_dB = +(out.voice_during_speech_LUFS - out.bed_during_speech_LUFS).toFixed(1);
  return out;
}

/* ---------- main ---------- */

const args = process.argv.slice(2);
if (args[0] === "--frames") {
  await stills(args[1].split(",").map(Number));
} else if (args[0] === "--audio") {
  const files = buildAudio(path.join(OUT, "audio.m4a"));
  console.log(report(files));
} else {
  const video = path.join(OUT, "video-only.mp4");
  if (!args.includes("--keep-video")) await renderVideo(video);
  const files = buildAudio(path.join(OUT, "audio.m4a"));
  const final = path.join(OUT, "handsel-demo.mp4");
  // Under 60 MB for upload: 6 Mb/s video (the render itself is kept at higher quality).
  ff(["-i", video, "-i", path.join(OUT, "audio.m4a"), "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "slow", "-b:v", "6000k", "-maxrate", "9000k", "-bufsize", "12000k", "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", "-shortest", final]);
  const levels = report(files);
  fs.writeFileSync(path.join(OUT, "levels.json"), JSON.stringify(levels, null, 2));
  console.log(levels);
  // The silent loop of the unwrapping for the submission's picture field.
  const loopSrc = path.join(OUT, "loop-src.mp4");
  await renderVideo(loopSrc, { from: LOOP[0], to: LOOP[1], captions: false });
  ff(["-i", loopSrc, "-vf", "fps=20,scale=960:-1:flags=lanczos", "-c:v", "libwebp_anim", "-loop", "0", "-quality", "78", "-compression_level", "6", "-an", path.join(OUT, "handsel-unwrap-loop.webp")]);
  console.log("done:", final);
}
