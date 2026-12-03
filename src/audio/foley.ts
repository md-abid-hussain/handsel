/**
 * One-shot recorded effects: each plays its sample from where the sound
 * really starts, with a little random pitch and level so no two are the
 * same, and cleans up after itself.
 */
import type { Engine } from "./engine";
import { between, releaseWhenDone } from "./nodes";
import type { Sample } from "./samples";

export interface ShotSpec {
  /** Target RMS of the sound's loud part, before the effects bus. */
  readonly level: number;
  /** Ceiling on its peak, before the effects bus; whichever of the two is lower wins. */
  readonly peak: number;
  /** Random pitch, in semitones either way. */
  readonly pitch: number;
  /** Random level: from this fraction up to 1. */
  readonly vary: number;
  /** Random pan up to this far from the centre. */
  readonly pan?: number;
  /** Pans across from -sweep to +sweep while it plays (a ribbon sliding through). */
  readonly sweep?: number;
}

/**
 * Levels are set by measurement, not yet by ear. In a Chromium offline render
 * of the shipped files these come out between about -27 dBFS RMS (rip, lid)
 * and -36 (ribbon, tissue) at the output. The tunes sit at about -31 LUFS
 * (engine.TUNE_LEVEL): the rip and the lid are heard over them, the softest
 * rustles sit alongside.
 */
export const SHOTS = {
  rip: { level: 0.075, peak: 0.42, pitch: 1, vary: 0.85 },
  ribbon: { level: 0.04, peak: 0.3, pitch: 1.5, vary: 0.8, sweep: 0.3 },
  lid: { level: 0.05, peak: 0.34, pitch: 1, vary: 0.85 },
  tissue: { level: 0.032, peak: 0.26, pitch: 1.5, vary: 0.8, pan: 0.2 },
  pop: { level: 0.06, peak: 0.3, pitch: 2, vary: 0.75, pan: 0.5 },
  shimmer: { level: 0.03, peak: 0.22, pitch: 0.4, vary: 0.85 },
} as const satisfies Record<string, ShotSpec>;

export type ShotName = keyof typeof SHOTS;

/** Attack fade: the start point can land mid-waveform. */
const FADE_IN = 0.004;
/** Longest fade at the end, where the sound has already died to about -50 dB. */
const FADE_OUT = 0.03;

/** Gain that brings a sample to `spec`'s level without passing its peak ceiling. */
export function shotGain(sample: Pick<Sample, "rms" | "peak">, spec: ShotSpec): number {
  return Math.min(spec.level / sample.rms, spec.peak / sample.peak);
}

/**
 * Plays `sample` once. `scale` multiplies the level (pops in a burst share
 * the headroom); `delay` is added to the start time.
 */
export function playShot(e: Engine, sample: Sample, spec: ShotSpec, scale = 1, delay = 0): void {
  const { ctx } = e;
  const when = ctx.currentTime + delay;
  const rate = 2 ** (between(-spec.pitch, spec.pitch) / 12);
  const length = (sample.end - sample.start) / rate;
  const level = shotGain(sample, spec) * between(spec.vary, 1) * scale;
  const fade = Math.min(FADE_OUT, length / 4);

  const src = ctx.createBufferSource();
  src.buffer = sample.buffer;
  src.playbackRate.value = rate;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(level, when + FADE_IN);
  env.gain.linearRampToValueAtTime(level, when + Math.max(FADE_IN, length - fade));
  env.gain.linearRampToValueAtTime(0, when + length);
  src.connect(env);

  const nodes: AudioNode[] = [src, env];
  const { pan = 0, sweep = 0 } = spec as { pan?: number; sweep?: number };
  if ((pan > 0 || sweep > 0) && typeof ctx.createStereoPanner === "function") {
    const panner = ctx.createStereoPanner();
    if (sweep > 0) {
      const side = Math.random() < 0.5 ? -1 : 1;
      panner.pan.setValueAtTime(-sweep * side, when);
      panner.pan.linearRampToValueAtTime(sweep * side, when + length);
    } else {
      panner.pan.value = between(-pan, pan);
    }
    env.connect(panner).connect(e.sfx);
    nodes.push(panner);
  } else {
    env.connect(e.sfx);
  }
  src.start(when, sample.start);
  src.stop(when + length + 0.005);
  releaseWhenDone([src], nodes);
}
