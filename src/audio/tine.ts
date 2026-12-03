/**
 * One plucked tooth of a music-box comb.
 *
 * A comb tooth is a clamped steel bar: almost a pure tone, with a bright
 * inharmonic overtone near 6.3x that dies within a few tens of milliseconds,
 * and a faint slow shimmer where two nearly equal vibrations beat. On top sits
 * the tick of the pin letting go. Higher teeth ring shorter.
 */
import type { Engine } from "./engine";
import { midiToFrequency } from "./score";
import { bandpass, between, clamp, noiseSource, releaseWhenDone, safeStop, strikeEnvelope } from "./nodes";

/** Peak level of the fundamental for a full-velocity note, before the limiter. */
export const TINE_LEVEL = 0.2;
/** Level of the pin tick relative to the fundamental. */
const PLUCK_LEVEL = 0.5;
/** Level of the slow-beating twin vibration; higher means more waver. */
const SHIMMER = 0.18;
/** First bending overtone of a clamped bar, relative to the fundamental. */
const BAR_OVERTONE = 6.27;
/** A glassier partial just under two octaves: the "metal" in the tone. */
const GLASS_OVERTONE = 3.93;

export interface Voice {
  readonly midi: number;
  readonly start: number;
  /** When the last of its sound stops; moves earlier if damped. */
  readonly end: number;
  /** Fades the tooth out from `at`, as when its pin comes round again. */
  damp(at: number, fade?: number): void;
  /** Drops a note that has not started yet. */
  cancel(): void;
}

export interface ToneSpec {
  midi: number;
  when: number;
  velocity: number;
  /** -1 (left) to 1 (right). */
  pan: number;
}

/** Seconds until a tooth is about 45 dB down: 1.65 s for C4, 1.0 s by G6. */
export function ringTime(midi: number): number {
  return clamp(1.65 - (midi - 60) * 0.021, 0.95, 1.7);
}

/** Fades partials out above ~3 kHz so the highs stay sweet on small speakers. */
function airRoll(freq: number): number {
  if (freq <= 3000) return 1;
  if (freq >= 9000) return 0;
  return Math.pow((9000 - freq) / 6000, 1.5);
}

/** Low teeth lean on their octave so phone speakers can still place them. */
function octaveWeight(midi: number): number {
  return 0.14 + 0.32 * clamp((74 - midi) / 14, 0, 1);
}

export function pluckTine(e: Engine, spec: ToneSpec, onEnded: (v: Voice) => void): Voice {
  const { ctx } = e;
  const { midi, when, velocity } = spec;
  const f = midiToFrequency(midi);
  const ring = ringTime(midi);
  const tau = ring / 5;
  const peak = TINE_LEVEL * velocity * (midi > 84 ? 1 - (midi - 84) * 0.025 : 1);
  let end = when + ring * 1.35;

  const damper = ctx.createGain();
  const nodes: AudioNode[] = [damper];
  let out: AudioNode = damper;
  if (typeof ctx.createStereoPanner === "function") {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(spec.pan, -1, 1);
    out = damper.connect(panner);
    nodes.push(panner);
  }
  out.connect(e.music);

  const sources: AudioScheduledSourceNode[] = [];
  const stops: number[] = [];
  const schedule = (src: AudioScheduledSourceNode, stopAt: number) => {
    src.stop(stopAt);
    sources.push(src);
    stops.push(stopAt);
  };

  const partial = (freq: number, gain: number, decay: number, attack: number) => {
    if (gain < 0.0004 || freq > ctx.sampleRate * 0.45) return;
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const env = strikeEnvelope(e, when, gain, attack, decay);
    osc.connect(env).connect(damper);
    osc.start(when);
    // Nine time constants is about -78 dB: inaudible, so the oscillator can go.
    schedule(osc, Math.min(end, when + attack + decay * 9));
    nodes.push(osc, env);
  };

  partial(f, peak, tau, 0.0015);
  // A second, very slightly sharp vibration: a slow 1-2 Hz shimmer.
  partial(f + between(0.7, 1.8), peak * SHIMMER, tau * 1.15, 0.002);
  partial(f * 2.0018, peak * octaveWeight(midi), tau * 0.38, 0.001);
  const glass = f * GLASS_OVERTONE;
  partial(glass, peak * 0.05 * airRoll(glass), Math.min(0.12, tau * 0.3), 0.0008);
  const bar = f * BAR_OVERTONE * between(0.99, 1.01);
  partial(bar, peak * 0.09 * airRoll(bar), Math.min(0.06, tau * 0.15), 0.0005);

  // The pin letting go of the tooth: a few milliseconds of filtered noise.
  const tick = noiseSource(e, when, 0.03);
  stops.push(when + 0.03);
  sources.push(tick);
  const tickFilter = bandpass(e, clamp(f * 2.4, 1800, 4000), 1.3);
  const tickEnv = strikeEnvelope(e, when, peak * PLUCK_LEVEL, 0.0006, 0.0035);
  tick.connect(tickFilter).connect(tickEnv).connect(damper);
  nodes.push(tick, tickFilter, tickEnv);

  let finished = false;
  const stopAllBy = (t: number) => {
    sources.forEach((src, i) => {
      if ((stops[i] ?? Infinity) > t) {
        safeStop(src, t);
        stops[i] = t;
      }
    });
    end = Math.min(end, t);
  };

  const voice: Voice = {
    midi,
    start: when,
    get end() {
      return end;
    },
    damp(at, fade = 0.03) {
      if (finished) return;
      const t = Math.max(at, ctx.currentTime);
      if (t >= end) return;
      damper.gain.setTargetAtTime(0, t, fade / 4);
      stopAllBy(t + fade * 1.5);
    },
    cancel() {
      if (!finished) stopAllBy(ctx.currentTime);
    },
  };

  releaseWhenDone(sources, nodes, () => {
    finished = true;
    onEnded(voice);
  });
  return voice;
}
