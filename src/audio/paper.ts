/**
 * Synthesised paper and foley, all from filtered noise and a couple of sine
 * sweeps. These play until the recorded effects (sfx.ts) have loaded, and
 * for good if they cannot load. Levels here are relative to the effects bus
 * (engine.SFX_LEVEL), which sits well under the music box.
 */
import type { PaperSfx } from "./contract";
import { type Engine, audibleEngine, reportOnce } from "./engine";
import {
  bandpass,
  between,
  clamp,
  logBetween,
  noiseSource,
  releaseWhenDone,
  strikeEnvelope,
} from "./nodes";

/** tear() calls closer together than this are ignored, so fast input cannot stack grains. */
export const TEAR_MIN_INTERVAL_MS = 25;
/** Each accepted tear() fills this much time with grains, overlapping the next call. */
const TEAR_WINDOW = 0.045;
/**
 * Peak of one paper grain at full intensity. Band-passed noise carries only a
 * slice of the noise's energy, so these peaks look high next to the sines.
 */
export const TEAR_GRAIN_LEVEL = 0.22;
const RIP_LEVEL = 0.3;
const RIBBON_LEVEL = 0.28;
const LID_LEVEL = 0.32;
const POP_LEVEL = 0.26;

interface GrainSpec {
  when: number;
  freq: number;
  q: number;
  length: number;
  gain: number;
  attack: number;
}

/** One short burst of band-passed noise: the basic unit of paper sound. */
function grain(e: Engine, g: GrainSpec, dest: AudioNode = e.sfx): void {
  const src = noiseSource(e, g.when, g.length * 4 + 0.01);
  const filter = bandpass(e, g.freq, g.q);
  // Tame the top: the ear is sharpest up there and phone speakers get harsh.
  const tame = g.freq > 4000 ? 4000 / g.freq : 1;
  const env = strikeEnvelope(e, g.when, g.gain * tame, g.attack, g.length / 2.5);
  src.connect(filter).connect(env).connect(dest);
  releaseWhenDone([src], [src, filter, env]);
}

/** Fibres giving way: a mix of short rasps and tiny bright snaps. */
function paperGrain(e: Engine, when: number, intensity: number, level: number): void {
  const snap = Math.random() < 0.3;
  const lift = 1 + intensity * 0.4;
  grain(
    e,
    snap
      ? {
          when,
          freq: logBetween(3000, 7000),
          q: between(1, 2.5),
          length: between(0.003, 0.008),
          gain: level * between(0.6, 1.1),
          attack: 0.0005,
        }
      : {
          when,
          freq: logBetween(1500, 4500) * lift,
          q: between(0.7, 1.8),
          length: between(0.012, 0.035),
          gain: level * between(0.35, 0.8),
          attack: 0.002,
        },
  );
}

function tear(e: Engine, intensity: number): void {
  const now = e.ctx.currentTime;
  const level = TEAR_GRAIN_LEVEL * (0.25 + 0.75 * intensity);
  const count = 2 + Math.round(intensity * 5 + Math.random());
  for (let i = 0; i < count; i++) paperGrain(e, now + Math.random() * TEAR_WINDOW, intensity, level);
  // Heavier tearing gets a little body from the thickness of the paper.
  if (intensity > 0.5 && Math.random() < 0.5) {
    grain(e, {
      when: now + Math.random() * TEAR_WINDOW,
      freq: between(1100, 1600),
      q: 0.8,
      length: between(0.03, 0.05),
      gain: level * 0.5,
      attack: 0.004,
    });
  }
}

/** The last strip coming away: a 0.4 s tear that falls in pitch, rough all the way. */
function rip(e: Engine): void {
  const now = e.ctx.currentTime;
  const length = 0.42;
  const src = noiseSource(e, now, length + 0.05);
  const filter = bandpass(e, 5200, 1.1);
  filter.frequency.setValueAtTime(5200, now);
  filter.frequency.exponentialRampToValueAtTime(1500, now + length);
  const env = e.ctx.createGain();
  env.gain.setValueAtTime(0, now);
  // Rough, jumpy amplitude every few milliseconds is what makes it sound fibrous.
  for (let t = 0.004; t < length; t += between(0.006, 0.016)) {
    const shape = t < 0.03 ? t / 0.03 : 1 - 0.75 * ((t - 0.03) / (length - 0.03));
    env.gain.linearRampToValueAtTime(RIP_LEVEL * shape * between(0.35, 1), now + t);
  }
  env.gain.linearRampToValueAtTime(0, now + length + 0.02);
  src.connect(filter).connect(env).connect(e.sfx);
  releaseWhenDone([src], [src, filter, env]);

  for (let i = 0; i < 7; i++) {
    const t = Math.random() * length * 0.85;
    paperGrain(e, now + t, 1 - t / length, TEAR_GRAIN_LEVEL * 0.8);
  }
}

/** Satin sliding loose: a smooth swell, its band gliding up and across. */
function ribbon(e: Engine): void {
  const { ctx } = e;
  const now = ctx.currentTime;
  const length = 0.36;
  const src = noiseSource(e, now, length + 0.02);
  const body = bandpass(e, 800, 1.2);
  body.frequency.setValueAtTime(800, now);
  body.frequency.exponentialRampToValueAtTime(2600, now + length * 0.65);
  body.frequency.exponentialRampToValueAtTime(2000, now + length);
  // A faint, high sheen for the silkiness of the fabric.
  const sheen = ctx.createBiquadFilter();
  sheen.type = "highpass";
  sheen.frequency.value = 5000;
  const sheenLevel = ctx.createGain();
  sheenLevel.gain.value = 0.18;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, now);
  env.gain.linearRampToValueAtTime(RIBBON_LEVEL, now + 0.13);
  env.gain.setTargetAtTime(0, now + 0.16, 0.06);
  src.connect(body).connect(env);
  src.connect(sheen).connect(sheenLevel).connect(env);

  const nodes: AudioNode[] = [src, body, sheen, sheenLevel, env];
  if (typeof ctx.createStereoPanner === "function") {
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(-0.35, now);
    pan.pan.linearRampToValueAtTime(0.35, now + length);
    env.connect(pan).connect(e.sfx);
    nodes.push(pan);
  } else {
    env.connect(e.sfx);
  }
  releaseWhenDone([src], nodes);
}

/** A sine whose pitch falls from `from` to `to` Hz while it decays. */
function drop(e: Engine, when: number, from: number, to: number, glide: number, peak: number, decay: number): void {
  const osc = e.ctx.createOscillator();
  osc.frequency.setValueAtTime(from, when);
  osc.frequency.exponentialRampToValueAtTime(to, when + glide);
  const env = strikeEnvelope(e, when, peak, 0.002, decay);
  osc.connect(env).connect(e.sfx);
  osc.start(when);
  osc.stop(when + decay * 8);
  releaseWhenDone([osc], [osc, env]);
}

/** The lid lifting: a soft cardboard thock, then a breath of air. */
function lid(e: Engine): void {
  const { ctx } = e;
  const now = ctx.currentTime;

  // The thud is felt on headphones; the box's own hollow tone and a papery
  // tap are what a phone speaker can actually play.
  drop(e, now, 190, 95, 0.09, LID_LEVEL, 0.04);
  drop(e, now, 330, 260, 0.06, LID_LEVEL * 0.5, 0.03);
  grain(e, { when: now, freq: 1800, q: 1, length: 0.02, gain: LID_LEVEL * 0.6, attack: 0.001 });

  const air = noiseSource(e, now, 0.34);
  const airFilter = bandpass(e, 1400, 0.7);
  airFilter.frequency.setValueAtTime(1400, now);
  airFilter.frequency.exponentialRampToValueAtTime(700, now + 0.3);
  const airEnv = ctx.createGain();
  airEnv.gain.setValueAtTime(0, now);
  airEnv.gain.linearRampToValueAtTime(LID_LEVEL * 0.25, now + 0.08);
  airEnv.gain.linearRampToValueAtTime(0, now + 0.32);
  air.connect(airFilter).connect(airEnv).connect(e.sfx);
  releaseWhenDone([air], [air, airFilter, airEnv]);
}

/** Tissue parting: a sparse, soft rustle, far quieter than a tear. */
function tissue(e: Engine): void {
  const now = e.ctx.currentTime;
  const level = TEAR_GRAIN_LEVEL * 0.3;
  for (let i = 0; i < 14; i++) {
    const t = Math.random() * 0.5;
    grain(e, {
      when: now + t,
      freq: logBetween(900, 3500),
      q: between(0.6, 1.2),
      length: between(0.02, 0.05),
      gain: level * between(0.4, 1) * (1 - t),
      attack: 0.004,
    });
  }
}

export interface SynthPaperSfx extends PaperSfx {
  tissue(): void;
}

export function createSynthPaperSfx(): SynthPaperSfx {
  let lastTear = -Infinity;
  let lastPop = -Infinity;
  let crowd = 0;

  function pop(e: Engine): void {
    const { ctx } = e;
    // Pops in a burst share the headroom instead of stacking up.
    const wall = performance.now();
    crowd = crowd * Math.exp(-(wall - lastPop) / 150) + 1;
    lastPop = wall;
    const level = POP_LEVEL / Math.sqrt(crowd);
    const when = ctx.currentTime + between(0, 0.012);
    const pitch = between(0.85, 1.15);

    const nodes: AudioNode[] = [];
    let dest: AudioNode = e.sfx;
    if (typeof ctx.createStereoPanner === "function") {
      const pan = ctx.createStereoPanner();
      pan.pan.value = between(-0.5, 0.5);
      pan.connect(e.sfx);
      dest = pan;
      nodes.push(pan);
    }

    // The membrane giving way: a quick downward blip.
    const body = ctx.createOscillator();
    body.frequency.setValueAtTime(760 * pitch, when);
    body.frequency.exponentialRampToValueAtTime(210 * pitch, when + 0.035);
    const bodyEnv = strikeEnvelope(e, when, level * 0.85, 0.001, 0.014);
    body.connect(bodyEnv).connect(dest);
    body.start(when);
    body.stop(when + 0.12);

    const crack = noiseSource(e, when, 0.05);
    const crackFilter = bandpass(e, 2200 * pitch, 0.8);
    const crackEnv = strikeEnvelope(e, when, level, 0.0005, 0.006);
    crack.connect(crackFilter).connect(crackEnv).connect(dest);

    // Confetti settling: a faint high fizz just after.
    const fizz = noiseSource(e, when + 0.01, 0.25);
    const fizzFilter = bandpass(e, 5200, 1.2);
    const fizzEnv = strikeEnvelope(e, when + 0.01, level * 0.1, 0.01, 0.05);
    fizz.connect(fizzFilter).connect(fizzEnv).connect(dest);

    nodes.push(body, bodyEnv, crack, crackFilter, crackEnv, fizz, fizzFilter, fizzEnv);
    releaseWhenDone([body, crack, fizz], nodes);
  }

  /** Runs `play` only when it would be heard; never throws. */
  function play(fn: (e: Engine) => void): void {
    try {
      const e = audibleEngine();
      if (e) fn(e);
    } catch (err) {
      reportOnce(err);
    }
  }

  return {
    tear(intensity) {
      if (!Number.isFinite(intensity)) return;
      const wall = performance.now();
      if (wall - lastTear < TEAR_MIN_INTERVAL_MS) return;
      play((e) => {
        lastTear = wall;
        tear(e, clamp(intensity, 0, 1));
      });
    },
    rip: () => play(rip),
    ribbon: () => play(ribbon),
    lid: () => play(lid),
    pop: () => play(pop),
    tissue: () => play(tissue),
  };
}
