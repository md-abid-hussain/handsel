/**
 * The one shared AudioContext and the mixing desk behind every sound.
 *
 *   music voices -> EQ -> music level ----------\
 *                         \-> reverb send        \
 *   recorded tunes -----> tune level -------------\
 *   effects ------------> effects level ---------> master (mute) -> limiter -> out
 *                         \-> reverb send        /
 *                    reverb <- high-pass <------/ (returns into master)
 *
 * Nothing here runs at import time: the context is created on the first
 * unlockAudio(), which the app calls from a user gesture.
 */
import { buildImpulse } from "./reverb";

/**
 * Level of the music box bus. The tunes sit under the paper: the music box
 * plays a written tune, and stands in for a recording that has not arrived,
 * at about the loudness of the recordings (measured; see CREDITS.md).
 */
export const MUSIC_LEVEL = 0.36;
/** Level of the effects bus. */
export const SFX_LEVEL = 0.62;
/**
 * Level of the recorded tunes. The files are levelled to -20 LUFS, so they
 * come out at about -31 LUFS: quiet by design, under the tearing (about -23
 * dBFS RMS at full speed) and the lid (-27), never a startle on a phone.
 */
export const TUNE_LEVEL = 0.32;
/** How much of the music box goes to the room. */
export const MUSIC_REVERB = 0.22;
const SFX_REVERB = 0.06;
/** Final trim after the limiter. */
const OUTPUT_LEVEL = 0.9;
/** Time constant of the mute fade, in seconds. */
const MUTE_FADE = 0.015;
const NOISE_SECONDS = 2;

export interface Engine {
  readonly ctx: AudioContext;
  /** Input for music box voices. */
  readonly music: AudioNode;
  /** Input for paper and foley effects. */
  readonly sfx: AudioNode;
  /** Input for recorded tunes: straight to the master, they carry their own room. */
  readonly tunes: AudioNode;
  /** Two seconds of white noise, shared by every noisy sound. */
  readonly noise: AudioBuffer;
}

interface Desk extends Engine {
  readonly master: GainNode;
}

let desk: Desk | null = null;
let muted = false;
let warned = false;
const engineListeners = new Set<(e: Engine) => void>();

/** Web Audio failures must never break the page; say so once in the console. */
export function reportOnce(err: unknown): void {
  if (warned) return;
  warned = true;
  console.warn("[audio] sound disabled for this call:", err);
}

type ContextClass = new (options?: AudioContextOptions) => AudioContext;

function contextClass(): ContextClass | undefined {
  const g = globalThis as { AudioContext?: ContextClass; webkitAudioContext?: ContextClass };
  if (typeof g.AudioContext === "function") return g.AudioContext;
  if (typeof g.webkitAudioContext === "function") return g.webkitAudioContext;
  return undefined;
}

function filter(ctx: AudioContext, type: BiquadFilterType, frequency: number, q: number, gain = 0): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

function level(ctx: AudioContext, value: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

function makeNoise(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.floor(NOISE_SECONDS * ctx.sampleRate), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function build(ctx: AudioContext): Desk {
  // A fast, hard knee: stacked notes are caught instead of clipping.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 4;
  limiter.ratio.value = 16;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.16;
  const out = level(ctx, OUTPUT_LEVEL);
  const master = level(ctx, muted ? 0 : 1);
  master.connect(limiter);
  limiter.connect(out);
  out.connect(ctx.destination);

  const reverb = ctx.createConvolver();
  reverb.buffer = buildImpulse(ctx);
  const reverbIn = filter(ctx, "highpass", 320, 0.7);
  reverbIn.connect(reverb);
  reverb.connect(master);

  // Music box: lose the rumble a phone cannot play, a little wooden warmth,
  // and a soft, rounded top, so it sits beside the recorded tunes rather
  // than ringing out over them.
  const music = level(ctx, MUSIC_LEVEL);
  const chain = [
    filter(ctx, "highpass", 170, 0.7),
    filter(ctx, "peaking", 900, 1.1, 2),
    filter(ctx, "highshelf", 4200, 0.7, -7),
    filter(ctx, "lowpass", 9000, 0.6),
  ];
  let tail: AudioNode = music;
  for (const f of chain) tail = tail.connect(f);
  tail.connect(master);
  tail.connect(level(ctx, MUSIC_REVERB)).connect(reverbIn);

  const tunes = level(ctx, TUNE_LEVEL);
  tunes.connect(master);

  const sfx = level(ctx, SFX_LEVEL);
  sfx.connect(master);
  sfx.connect(level(ctx, SFX_REVERB)).connect(reverbIn);

  return { ctx, music, sfx, tunes, master, noise: makeNoise(ctx) };
}

/** Old iOS only unlocks output once a buffer has played inside the gesture. */
function primeOutput(ctx: AudioContext): void {
  const src = ctx.createBufferSource();
  src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  src.connect(ctx.destination);
  src.onended = () => src.disconnect();
  src.start(0);
}

function ensureDesk(): Desk | null {
  if (desk && desk.ctx.state !== "closed") return desk;
  desk = null;
  const Ctor = contextClass();
  if (!Ctor) return null;
  const ctx = new Ctor({ latencyHint: "interactive" });
  desk = build(ctx);
  primeOutput(ctx);
  for (const listener of engineListeners) tell(listener, desk);
  return desk;
}

function tell(listener: (e: Engine) => void, e: Engine): void {
  try {
    listener(e);
  } catch (err) {
    reportOnce(err);
  }
}

/**
 * Calls `listener` with each new engine as it is built (the first unlock, or
 * after a closed context is replaced), and at once if one exists already.
 * The context may still be suspended at that point. Returns an unsubscribe.
 */
export function onEngine(listener: (e: Engine) => void): () => void {
  engineListeners.add(listener);
  if (desk && desk.ctx.state !== "closed") tell(listener, desk);
  return () => {
    engineListeners.delete(listener);
  };
}

/**
 * Creates the shared context on first use and resumes it whenever the
 * browser has suspended it (tab hidden, iOS interruption). Safe to call on
 * every pointerdown.
 */
export function unlockAudio(): Promise<void> {
  try {
    const d = ensureDesk();
    if (d && d.ctx.state !== "running") {
      return d.ctx.resume().catch((err: unknown) => reportOnce(err));
    }
  } catch (err) {
    reportOnce(err);
  }
  return Promise.resolve();
}

export function setMuted(value: boolean): void {
  muted = Boolean(value);
  if (!desk) return;
  try {
    const gain = desk.master.gain;
    const now = desk.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(muted ? 0 : 1, now, MUTE_FADE);
  } catch (err) {
    reportOnce(err);
  }
}

export function isMuted(): boolean {
  return muted;
}

/** The engine if one has been built and not closed, running or not. */
export function currentEngine(): Engine | null {
  return desk && desk.ctx.state !== "closed" ? desk : null;
}

/** The engine if its clock is running (muted or not), else null. */
export function runningEngine(): Engine | null {
  return desk && desk.ctx.state === "running" ? desk : null;
}

/** The engine if a new sound would be heard right now, else null. */
export function audibleEngine(): Engine | null {
  return muted ? null : runningEngine();
}
