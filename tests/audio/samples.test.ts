/** Measuring decoded recordings, in plain arrays: no Web Audio needed. */
import { describe, expect, it } from "vitest";
import {
  MAX_LENGTH_SCALE,
  PITCH_LIFT,
  PITCH_SPREAD,
  grainLength,
  grainsPerSecond,
  tearLevel,
} from "../../src/audio/granular";
import { CORE_SAMPLES, SAMPLE_NAMES, TEAR_GRAIN_SPAN, analyseSample } from "../../src/audio/samples";

const RATE = 44100;

/** Deterministic noise in [-1, 1). */
function noise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 2 ** 32) * 2 - 1;
  };
}

/** Silence, then noise of `amp` from `from` to `to` seconds, then silence. */
function burst(seconds: number, from: number, to: number, amp: number, seed = 1): Float32Array {
  const data = new Float32Array(Math.round(seconds * RATE));
  const rnd = noise(seed);
  for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) data[i] = rnd() * amp;
  return data;
}

describe("analyseSample", () => {
  it("rejects silence and scraps too short to use", () => {
    expect(analyseSample(new Float32Array(RATE), RATE)).toBeNull();
    expect(analyseSample(burst(0.01, 0, 0.01, 0.5), RATE)).toBeNull();
    expect(analyseSample(burst(1, 0.1, 0.9, 0.5), 0)).toBeNull();
  });

  it("skips leading silence such as MP3 encoder delay, keeping the attack", () => {
    // 1105 samples is what an MP3 encoder and decoder typically add in front.
    const lead = 1105 / RATE;
    const info = analyseSample(burst(1, lead, 0.8, 0.5), RATE);
    expect(info).not.toBeNull();
    expect(info!.start).toBeLessThanOrEqual(lead);
    expect(info!.start).toBeGreaterThan(lead - 0.01);
  });

  it("finds where the sound has died away and measures its loud part", () => {
    const data = burst(2, 0.1, 1.2, 0.4);
    const info = analyseSample(data, RATE)!;
    expect(info.end).toBeGreaterThan(1.19);
    expect(info.end).toBeLessThan(1.25);
    expect(info.peak).toBeLessThanOrEqual(0.4);
    expect(info.peak).toBeGreaterThan(0.39);
    // Uniform noise of amplitude a has an RMS of a / sqrt(3).
    expect(info.rms).toBeCloseTo(0.4 / Math.sqrt(3), 2);
    expect(info.spots).toEqual([]);
  });

  it("only offers grain spots where a whole grain of steady sound follows", () => {
    const data = burst(2, 0.05, 1.9, 0.5);
    // A near-silent gap in the middle of the tear.
    for (let i = Math.round(0.8 * RATE); i < Math.round(1.1 * RATE); i++) data[i] = (data[i] ?? 0) * 0.01;
    const info = analyseSample(data, RATE, TEAR_GRAIN_SPAN)!;
    expect(info.spots.length).toBeGreaterThan(80);
    for (const t of info.spots) {
      expect(t).toBeGreaterThanOrEqual(info.start);
      expect(t + TEAR_GRAIN_SPAN).toBeLessThanOrEqual(info.end);
      // Neither inside the gap nor running into it.
      expect(t + TEAR_GRAIN_SPAN <= 0.81 || t >= 1.1 - 1e-9).toBe(true);
    }
  });
});

describe("granular tear settings", () => {
  it("a grain never needs more of a recording than the spots leave room for", () => {
    const longest = grainLength(0) * MAX_LENGTH_SCALE * 2 ** ((PITCH_SPREAD + 0.5 * PITCH_LIFT) / 12);
    expect(longest).toBeLessThanOrEqual(TEAR_GRAIN_SPAN);
  });

  it("faster tearing means denser, shorter grains and a higher level", () => {
    expect(grainsPerSecond(1)).toBeGreaterThan(grainsPerSecond(0) * 3);
    expect(grainLength(1)).toBeLessThan(grainLength(0));
    expect(tearLevel(1)).toBeGreaterThan(tearLevel(0) * 2);
    // Grains always overlap their neighbours a little, so a tear never breaks into clicks.
    for (const i of [0, 0.5, 1]) expect(grainsPerSecond(i) * grainLength(i)).toBeGreaterThan(1.3);
    expect(grainsPerSecond(-5)).toBe(grainsPerSecond(0));
    expect(grainsPerSecond(5)).toBe(grainsPerSecond(1));
  });

  it("loads everything but the room bed up front", () => {
    expect(CORE_SAMPLES).not.toContain("room");
    expect(CORE_SAMPLES.length).toBe(SAMPLE_NAMES.length - 1);
  });
});
