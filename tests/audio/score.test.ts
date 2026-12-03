import { describe, expect, it } from "vitest";
import type { Melody } from "../../src/audio/contract";
import { MELODIES, arrangementFor } from "../../src/audio/melodies";
import {
  ACCOMPANIMENT_VELOCITY,
  BEAT_DISTANCE,
  CRANK_MAX_LAG,
  CRANK_STAGGER,
  MAX_ONSETS_PER_CRANK,
  RITARDANDO_BEATS,
  type Score,
  beatTime,
  buildScore,
  crankScore,
  interpolate,
  midiToFrequency,
  noteStarts,
  octaveShift,
  planBurst,
} from "../../src/audio/score";

/** Deterministic PRNG so failures are reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const simple: Melody = {
  id: "t",
  name: "Test",
  bpm: 120,
  notes: [
    [72, 1],
    [null, 1],
    [76, 0.5],
    [79, 0.5],
    [84, 1],
  ],
};

/** Every onset crossed by cranking `parts` one after another, from the start. */
function crankAll(score: Score, parts: readonly number[], limit = Infinity) {
  let cursor = 0;
  const crossed: number[] = [];
  for (const beats of parts) {
    const step = crankScore(score, cursor, beats, limit);
    cursor = step.cursor;
    crossed.push(...step.crossed);
  }
  return { cursor, crossed };
}

describe("midiToFrequency", () => {
  it("is A440 based and doubles per octave", () => {
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(81)).toBeCloseTo(880, 9);
    expect(midiToFrequency(57)).toBeCloseTo(220, 9);
    expect(midiToFrequency(60)).toBeCloseTo(261.6256, 3);
    expect(midiToFrequency(70) / midiToFrequency(69)).toBeCloseTo(Math.pow(2, 1 / 12), 12);
  });
});

describe("noteStarts", () => {
  it("accumulates lengths, counting rests", () => {
    expect(noteStarts(simple.notes)).toEqual({ starts: [0, 1, 2, 2.5, 3], total: 4 });
  });

  it("treats invalid lengths as zero", () => {
    expect(noteStarts([[60, 1], [62, -2], [64, Number.NaN], [65, 2]])).toEqual({ starts: [0, 1, 1, 1], total: 3 });
  });
});

describe("buildScore", () => {
  it("places sounded notes on their beats and skips rests", () => {
    const score = buildScore(simple);
    expect(score.totalBeats).toBe(4);
    expect(score.bpm).toBe(120);
    expect(score.onsets.map((o) => o.beat)).toEqual([0, 2, 2.5, 3]);
    expect(score.onsets.map((o) => o.notes.map((n) => n.midi))).toEqual([[72], [76], [79], [84]]);
  });

  it("merges an accompaniment into shared rows and accents downbeats", () => {
    const score = buildScore(simple, {
      beatsPerBar: 2,
      accompaniment: [
        [60, 2],
        [67, 1.5],
        [64, 0.5],
      ],
    });
    expect(score.onsets.map((o) => o.beat)).toEqual([0, 2, 2.5, 3, 3.5]);
    const first = score.onsets[0]!.notes;
    expect(first.map((n) => n.midi).sort()).toEqual([60, 72]);
    const bass = first.find((n) => n.midi === 60)!;
    expect(bass.velocity).toBeGreaterThan(ACCOMPANIMENT_VELOCITY);
    const offbeat = score.onsets[4]!.notes[0]!;
    expect(offbeat.velocity).toBe(ACCOMPANIMENT_VELOCITY);
  });

  it("ignores an accompaniment of the wrong length", () => {
    const score = buildScore(simple, { beatsPerBar: 4, accompaniment: [[60, 3]] });
    expect(score.onsets.flatMap((o) => o.notes)).toHaveLength(4);
  });

  it("moves a low tune up into the music box's compass", () => {
    const low: Melody = { id: "low", name: "Low", bpm: 90, notes: [[48, 1], [52, 1], [55, 1], [60, 1]] };
    const midis = buildScore(low).onsets.map((o) => o.notes[0]!.midi);
    expect(midis).toEqual([72, 76, 79, 84]);
  });

  it("survives empty and broken melodies", () => {
    const empty = buildScore({ id: "e", name: "E", bpm: 100, notes: [] });
    expect(empty.onsets).toHaveLength(0);
    expect(empty.totalBeats).toBe(0);
    const rests = buildScore({ id: "r", name: "R", bpm: Number.NaN, notes: [[null, 2]] });
    expect(rests.onsets).toHaveLength(0);
    expect(rests.bpm).toBeGreaterThan(0);
    const odd = buildScore({ id: "o", name: "O", bpm: -5, notes: [[Number.NaN, 1], [70, 0], [72, 1]] });
    expect(odd.onsets.map((o) => o.beat)).toEqual([1]);
  });
});

describe("crankScore", () => {
  const score = buildScore(simple);

  it("sounds the first note on the very first turn", () => {
    const step = crankScore(score, 0, 0.01);
    expect(step.crossed).toEqual([0]);
    expect(step.cursor).toBeCloseTo(0.01, 12);
  });

  it("crosses onsets in [cursor, cursor + beats)", () => {
    expect(crankScore(score, 0, 2).crossed).toEqual([0]);
    expect(crankScore(score, 2, 0.5).crossed).toEqual([1]);
    expect(crankScore(score, 2.5, 0.25).crossed).toEqual([2]);
    expect(crankScore(score, 2.6, 0.3).crossed).toEqual([]);
  });

  it("loops: one full turn crosses every onset once and lands back at the start", () => {
    const step = crankScore(score, 0, 4);
    expect(step.crossed).toEqual([0, 1, 2, 3]);
    expect(step.cursor).toBe(0);
    expect(crankScore(score, 3.5, 1).crossed).toEqual([0]);
  });

  it("loops several times in order", () => {
    const step = crankScore(score, 1, 10);
    expect(step.crossed).toEqual([1, 2, 3, 0, 1, 2, 3, 0, 1, 2]);
    expect(step.cursor).toBeCloseTo(3, 12);
  });

  it("ignores zero, negative and non-finite turns", () => {
    for (const beats of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const step = crankScore(score, 1.5, beats);
      expect(step.crossed).toEqual([]);
      expect(step.cursor).toBe(1.5);
    }
  });

  it("is harmless on an empty score", () => {
    const empty = buildScore({ id: "e", name: "E", bpm: 100, notes: [] });
    expect(crankScore(empty, 0, 5)).toEqual({ cursor: 0, crossed: [], skipped: 0 });
  });

  it("keeps only the latest onsets when over the limit", () => {
    const step = crankScore(score, 0, 8, 3);
    expect(step.crossed).toEqual([1, 2, 3]);
    expect(step.skipped).toBe(5);
  });

  it("fast-forwards huge turns without changing the result", () => {
    const tune = buildScore(MELODIES[0]!, arrangementFor(MELODIES[0]!));
    const beats = tune.totalBeats * 1000 + 7.25;
    const fast = crankScore(tune, 3, beats, MAX_ONSETS_PER_CRANK);
    const slow = crankScore(tune, 3, beats);
    expect(fast.crossed).toEqual(slow.crossed.slice(-MAX_ONSETS_PER_CRANK));
    expect(fast.skipped).toBe(slow.crossed.length - MAX_ONSETS_PER_CRANK);
    expect(fast.cursor).toBeCloseTo(slow.cursor, 6);
  });

  describe.each(MELODIES.map((m) => [m.id, m] as const))("split invariance: %s", (_id, melody) => {
    const tune = buildScore(melody, arrangementFor(melody));
    const total = tune.totalBeats;

    it("many small turns equal one big turn (exact binary fractions)", () => {
      const random = rng(17);
      for (let trial = 0; trial < 40; trial++) {
        const parts: number[] = [];
        let sum = 0;
        while (sum < total * 2.6) {
          const part = Math.ceil(random() * 96) / 64; // 1/64 to 1.5 beats
          parts.push(part);
          sum += part;
        }
        const whole = crankAll(tune, [sum]);
        const split = crankAll(tune, parts);
        expect(split.crossed).toEqual(whole.crossed);
        expect(split.cursor).toBe(whole.cursor);
      }
    });

    it("many small turns equal one big turn (arbitrary tear distances)", () => {
      const random = rng(99);
      for (let trial = 0; trial < 40; trial++) {
        const distances = Array.from({ length: 300 }, () => random() * 0.03);
        const beats = distances.map((d) => d / BEAT_DISTANCE);
        const sum = beats.reduce((a, b) => a + b, 0);
        const whole = crankAll(tune, [sum]);
        const split = crankAll(tune, beats);
        expect(split.crossed).toEqual(whole.crossed);
        expect(split.cursor).toBeCloseTo(whole.cursor, 9);
      }
    });

    it("every onset is crossed exactly once per turn of the cylinder", () => {
      const { crossed } = crankAll(tune, Array.from({ length: total * 8 }, () => 0.125));
      expect(crossed).toEqual(tune.onsets.map((_, i) => i));
    });
  });
});

describe("planBurst", () => {
  it("staggers onsets from now, in order", () => {
    const { times, dropped } = planBurst(3, 10, -Infinity);
    expect(dropped).toBe(0);
    expect(times[0]).toBe(10);
    expect(times[1]! - times[0]!).toBeCloseTo(CRANK_STAGGER, 12);
    expect(times[2]! - times[1]!).toBeCloseTo(CRANK_STAGGER, 12);
  });

  it("fits a full burst exactly within the lag allowance", () => {
    const { times, dropped } = planBurst(MAX_ONSETS_PER_CRANK, 5, -Infinity);
    expect(dropped).toBe(0);
    expect(times[times.length - 1]! - 5).toBeLessThanOrEqual(CRANK_MAX_LAG + 1e-9);
  });

  it("never sounds before the previous call's last note", () => {
    const { times } = planBurst(2, 1, 1.02);
    expect(times[0]).toBeCloseTo(1.02 + CRANK_STAGGER, 12);
  });

  it("drops the earliest onsets rather than lagging", () => {
    const { times, dropped } = planBurst(5, 1, 1 + CRANK_MAX_LAG - CRANK_STAGGER);
    expect(times).toHaveLength(1);
    expect(dropped).toBe(4);
  });

  it("drops everything when the queue is already full, so a stalled clock cannot pile notes up", () => {
    let last = -Infinity;
    for (let call = 0; call < 50; call++) {
      const { times } = planBurst(2, 3, last);
      last = times[times.length - 1] ?? last;
    }
    expect(last).toBeLessThanOrEqual(3 + CRANK_MAX_LAG + 1e-9);
    expect(planBurst(3, 3, last)).toEqual({ times: [], dropped: 3 });
  });

  it("returns nothing for no onsets", () => {
    expect(planBurst(0, 1, 0)).toEqual({ times: [], dropped: 0 });
  });
});

describe("beatTime", () => {
  it("keeps strict tempo until the ritardando", () => {
    expect(beatTime(0, 32, 0.5)).toBe(0);
    expect(beatTime(10, 32, 0.5)).toBe(5);
    expect(beatTime(32 - RITARDANDO_BEATS, 32, 0.5)).toBeCloseTo((32 - RITARDANDO_BEATS) * 0.5, 12);
  });

  it("slows smoothly over the last beats", () => {
    let prevGap = 0;
    for (let b = 0; b < 32; b += 0.25) {
      const gap = beatTime(b + 0.25, 32, 0.5) - beatTime(b, 32, 0.5);
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeGreaterThanOrEqual(prevGap - 1e-12);
      prevGap = gap;
    }
    expect(beatTime(32, 32, 0.5)).toBeGreaterThan(16);
    expect(beatTime(32, 32, 0.5)).toBeLessThan(16 + RITARDANDO_BEATS * 0.5 * 0.5);
  });
});

describe("interpolate", () => {
  it("is piecewise linear and clamps", () => {
    const xs = [0, 1, 3];
    const ys = [0, 10, 20];
    expect(interpolate(xs, ys, -1)).toBe(0);
    expect(interpolate(xs, ys, 0.5)).toBe(5);
    expect(interpolate(xs, ys, 2)).toBe(15);
    expect(interpolate(xs, ys, 9)).toBe(20);
    expect(interpolate([], [], 1)).toBe(0);
  });
});

describe("octaveShift", () => {
  it("leaves comfortable tunes alone and moves low or high ones by octaves", () => {
    expect(octaveShift([76, 91])).toBe(0);
    expect(octaveShift([48, 60])).toBe(24);
    expect(octaveShift([100, 110])).toBe(-24);
    expect(octaveShift([40, 100])).toBe(0);
    expect(octaveShift([])).toBe(0);
  });
});
