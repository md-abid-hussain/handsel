/**
 * Tearing from recordings. A finger tearing paper calls tear() many times a
 * second; each call fills the next TEAR_HORIZON seconds with short,
 * overlapping grains cut from random places in the four recorded tears, at a
 * slightly random pitch. How many grains, how long and how loud follow the
 * tearing speed; how often tear() is called does not matter, so fast input
 * cannot machine-gun. The grains of one gesture share a bus whose level
 * follows the speed and falls away within about a tenth of a second once the
 * calls stop. No timers: a gesture that stops simply runs out of grains, and
 * its nodes are released when the last one ends.
 */
import type { Engine } from "./engine";
import { between, clamp, releaseWhenDone } from "./nodes";
import type { Sample } from "./samples";

/** Grains are scheduled this far ahead of the audio clock on every call. */
export const TEAR_HORIZON = 0.1;
/** After the last call the level holds this long... */
export const TEAR_HOLD = 0.085;
/** ...then falls with this time constant. */
export const TEAR_RELEASE = 0.03;
/**
 * Bus level at full speed. The grains are normalised so their sum has an RMS
 * of about 0.55 before this. Measured in a Chromium offline render of the
 * shipped files, this puts a fast tear near -29 dBFS RMS at the output and a
 * slow one near -35, against about -20 for the music box (the old
 * synthesised tear measured -35 and -45).
 */
export const TEAR_LEVEL = 0.11;
/** Random spread of grain pitch, in semitones either way. */
export const PITCH_SPREAD = 1;
/** Faster tearing sounds a little higher: semitones from slowest to fastest. */
export const PITCH_LIFT = 1.5;
/** Grain lengths vary up to this factor above grainLength(). */
export const MAX_LENGTH_SCALE = 1.25;
const MIN_LENGTH_SCALE = 0.8;
const MAX_GRAINS_PER_CALL = 8;
/** Time constant for following changes of speed. */
const SMOOTHING = 0.06;
/** The bus level is re-aimed at most this often, however often tear() is called. */
const PARAM_INTERVAL = 0.015;
/** Each grain is panned at random up to this far from the centre. */
const SPREAD = 0.3;
/** High shelf: slow tearing is a touch duller than fast. */
const TONE_FREQUENCY = 4500;

/** Grains started per second at intensity `i`. */
export function grainsPerSecond(i: number): number {
  return 14 + 36 * clamp(i, 0, 1);
}

/** Typical grain length in seconds: longer and sparser when slow, shorter and denser when fast. */
export function grainLength(i: number): number {
  return 0.1 - 0.035 * clamp(i, 0, 1);
}

/** Level the gesture bus aims for at intensity `i`. */
export function tearLevel(i: number): number {
  return TEAR_LEVEL * (0.45 + 0.55 * clamp(i, 0, 1));
}

function toneFor(i: number): number {
  return -5 + 5 * clamp(i, 0, 1);
}

interface Voice {
  readonly ctx: BaseAudioContext;
  readonly bus: GainNode;
  readonly tone: BiquadFilterNode;
  live: number;
  /** Audio time of the next grain. */
  next: number;
  /** Smoothed intensity. */
  speed: number;
  lastCall: number;
  lastAim: number;
  done: boolean;
}

export interface TearGranulator {
  /** One tear() call: `intensity` 0 to 1, `samples` the recorded tears ready to use (at least one). */
  tear(e: Engine, intensity: number, samples: readonly Sample[]): void;
}

export function createTearGranulator(): TearGranulator {
  let voice: Voice | null = null;

  function open(e: Engine, now: number, speed: number): Voice {
    const { ctx } = e;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(tearLevel(speed), now);
    bus.gain.setTargetAtTime(0, now + TEAR_HOLD, TEAR_RELEASE);
    const tone = ctx.createBiquadFilter();
    tone.type = "highshelf";
    tone.frequency.value = TONE_FREQUENCY;
    tone.gain.value = toneFor(speed);
    bus.connect(tone).connect(e.sfx);
    return { ctx, bus, tone, live: 0, next: now, speed, lastCall: now, lastAim: now, done: false };
  }

  function close(v: Voice): void {
    v.done = true;
    for (const n of [v.bus, v.tone]) {
      try {
        n.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    if (voice === v) voice = null;
  }

  /** Re-aims the bus at the current speed and pushes the release out past this call. */
  function aim(v: Voice, now: number): void {
    v.lastAim = now;
    const g = v.bus.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(tearLevel(v.speed), now, 0.025);
    g.setTargetAtTime(0, now + TEAR_HOLD, TEAR_RELEASE);
    v.tone.gain.setTargetAtTime(toneFor(v.speed), now, 0.05);
  }

  function grain(v: Voice, when: number, samples: readonly Sample[]): void {
    const { ctx } = v;
    const i = v.speed;
    const s = samples[Math.floor(Math.random() * samples.length)];
    if (!s || s.spots.length === 0) return;
    const length = grainLength(i) * between(MIN_LENGTH_SCALE, MAX_LENGTH_SCALE);
    const rate = 2 ** ((between(-PITCH_SPREAD, PITCH_SPREAD) + (i - 0.5) * PITCH_LIFT) / 12);
    const span = length * rate;
    const spot = s.spots[Math.floor(Math.random() * s.spots.length)] ?? s.start;
    const offset = clamp(spot + between(0, 0.01), 0, Math.max(0, s.buffer.duration - span - 0.002));
    // Overlapping noise adds up by power: scale each grain so density changes texture, not loudness.
    const overlap = Math.max(1, grainsPerSecond(i) * grainLength(i));
    const peak = Math.min(8, between(0.6, 1) / (s.rms * Math.sqrt(overlap)));

    const src = ctx.createBufferSource();
    src.buffer = s.buffer;
    src.playbackRate.value = rate;
    const env = ctx.createGain();
    // A soft trapezoid: no corners, so no clicks, whatever the recording is doing there.
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + length * 0.3);
    env.gain.linearRampToValueAtTime(peak, when + length * 0.5);
    env.gain.linearRampToValueAtTime(0, when + length);
    src.connect(env);
    const nodes: AudioNode[] = [src, env];
    if (typeof ctx.createStereoPanner === "function") {
      const pan = ctx.createStereoPanner();
      pan.pan.value = between(-SPREAD, SPREAD);
      env.connect(pan).connect(v.bus);
      nodes.push(pan);
    } else {
      env.connect(v.bus);
    }
    src.start(when, offset);
    src.stop(when + length + 0.005);
    v.live += 1;
    releaseWhenDone([src], nodes, () => {
      v.live -= 1;
      if (v.live <= 0) close(v);
    });
  }

  return {
    tear(e, intensity, samples) {
      if (samples.length === 0) return;
      const now = e.ctx.currentTime;
      const x = clamp(intensity, 0, 1);
      let v = voice;
      if (!v || v.done || v.ctx !== e.ctx) {
        v = open(e, now, x);
        voice = v;
      } else {
        const dt = Math.max(0, now - v.lastCall);
        v.speed += (x - v.speed) * (1 - Math.exp(-dt / SMOOTHING));
        if (now - v.lastAim >= PARAM_INTERVAL) aim(v, now);
      }
      v.lastCall = now;

      const until = now + TEAR_HORIZON;
      let t = Math.max(v.next, now + 0.004);
      for (let k = 0; t < until && k < MAX_GRAINS_PER_CALL; k++) {
        grain(v, t, samples);
        t += between(0.6, 1.4) / grainsPerSecond(v.speed);
      }
      v.next = t;
      // A gesture so sparse that no grain is under way has nothing to keep it open.
      if (v.live === 0) close(v);
    },
  };
}
