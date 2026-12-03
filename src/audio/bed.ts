/**
 * A very quiet room-and-fire bed under everything, off unless asked for.
 * The recording is not a seamless loop (and MP3 padding would break one
 * anyway), so it plays as overlapping passes, each from a slightly different
 * start and pitch, joined by long equal-power crossfades.
 */
import { type Engine, reportOnce } from "./engine";
import { between, releaseWhenDone, safeStop } from "./nodes";
import type { Sample } from "./samples";

/** Target RMS before the effects bus: about -48 dBFS after it. A bed, not a feature. */
export const BED_LEVEL = 0.006;
const BED_PEAK = 0.06;
export const BED_FADE_IN = 3;
export const BED_FADE_OUT = 1.5;
export const BED_CROSSFADE = 1.5;
/** How far ahead passes are scheduled, and how often that is checked. */
const LOOKAHEAD = 1.2;
const TICK_MS = 400;
const CURVE_POINTS = 32;

let fadeInCurve: Float32Array | null = null;
let fadeOutCurve: Float32Array | null = null;

/** Quarter sine and cosine: two uncorrelated beds crossfaded this way keep a steady level. */
function curves(): [Float32Array, Float32Array] {
  if (!fadeInCurve || !fadeOutCurve) {
    fadeInCurve = new Float32Array(CURVE_POINTS);
    fadeOutCurve = new Float32Array(CURVE_POINTS);
    for (let i = 0; i < CURVE_POINTS; i++) {
      const x = (i / (CURVE_POINTS - 1)) * (Math.PI / 2);
      fadeInCurve[i] = Math.sin(x);
      fadeOutCurve[i] = Math.cos(x);
    }
  }
  return [fadeInCurve, fadeOutCurve];
}

interface Run {
  readonly e: Engine;
  readonly sample: Sample;
  readonly out: GainNode;
  readonly sources: Set<AudioBufferSourceNode>;
  next: number;
  timer: ReturnType<typeof setInterval> | null;
  stopped: boolean;
}

export interface Bed {
  /** Fades the bed in on `e` (no-op if it is already playing there). */
  start(e: Engine, sample: Sample): void;
  /** Fades it out and releases everything. */
  stop(): void;
  readonly playing: boolean;
}

export function createBed(): Bed {
  let run: Run | null = null;

  function pass(r: Run): void {
    const { ctx } = r.e;
    const s = r.sample;
    const usable = s.end - s.start;
    // Start each pass up to 2 s in, keeping at least three crossfades of sound.
    const skip = Math.random() * Math.min(2, Math.max(0, usable - BED_CROSSFADE * 3));
    const offset = s.start + skip;
    const rate = 2 ** (between(-0.3, 0.3) / 12);
    const length = (s.end - offset) / rate;
    const xf = Math.min(BED_CROSSFADE, length / 3);
    const at = Math.max(r.next, ctx.currentTime + 0.01);
    const [fadeIn, fadeOut] = curves();

    const src = ctx.createBufferSource();
    src.buffer = s.buffer;
    src.playbackRate.value = rate;
    const env = ctx.createGain();
    env.gain.setValueCurveAtTime(fadeIn, at, xf);
    env.gain.setValueCurveAtTime(fadeOut, at + length - xf, xf);
    src.connect(env).connect(r.out);
    src.start(at, offset);
    src.stop(at + length);
    r.sources.add(src);
    r.next = at + length - xf;
    releaseWhenDone([src], [src, env], () => {
      r.sources.delete(src);
      if (r.stopped && r.sources.size === 0) r.out.disconnect();
    });
  }

  function fill(r: Run): void {
    if (r.stopped) return;
    const { ctx } = r.e;
    if (ctx.state === "closed") {
      halt(r);
      return;
    }
    // A suspended clock stands still, so nothing piles up while the tab is hidden.
    for (let i = 0; i < 4 && r.next < ctx.currentTime + LOOKAHEAD; i++) pass(r);
  }

  function halt(r: Run): void {
    if (r.stopped) return;
    r.stopped = true;
    if (r.timer !== null) clearInterval(r.timer);
    r.timer = null;
    const { ctx } = r.e;
    const now = ctx.currentTime;
    if (ctx.state !== "closed") {
      r.out.gain.cancelScheduledValues(now);
      r.out.gain.setTargetAtTime(0, now, BED_FADE_OUT / 4);
    }
    for (const src of r.sources) safeStop(src, now + BED_FADE_OUT);
    if (r.sources.size === 0) r.out.disconnect();
    if (run === r) run = null;
  }

  return {
    start(e, sample) {
      if (run && run.e.ctx === e.ctx) return;
      if (run) halt(run);
      if (sample.end - sample.start < 1) return;
      const now = e.ctx.currentTime;
      const out = e.ctx.createGain();
      const level = Math.min(BED_LEVEL / sample.rms, BED_PEAK / sample.peak);
      out.gain.setValueAtTime(0, now);
      out.gain.setTargetAtTime(level, now, BED_FADE_IN / 4);
      out.connect(e.sfx);
      const r: Run = { e, sample, out, sources: new Set(), next: now + 0.02, timer: null, stopped: false };
      run = r;
      fill(r);
      r.timer = setInterval(() => {
        try {
          fill(r);
        } catch (err) {
          reportOnce(err);
          halt(r);
        }
      }, TICK_MS);
    },
    stop() {
      if (run) halt(run);
    },
    get playing() {
      return run !== null;
    },
  };
}
