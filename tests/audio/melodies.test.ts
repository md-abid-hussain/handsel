import { describe, expect, it } from "vitest";
import type { Melody } from "../../src/audio/contract";
import { MELODIES, arrangementFor } from "../../src/audio/melodies";
import { buildScore, noteStarts } from "../../src/audio/score";

const sounded = (m: Melody) => m.notes.filter(([midi]) => midi !== null).map(([midi]) => midi as number);

describe("MELODIES", () => {
  it("are the four tunes, with distinct short names", () => {
    expect(MELODIES.map((m) => m.id)).toEqual(["lullaby", "skipping", "wistful", "bouncy"]);
    const names = MELODIES.map((m) => m.name);
    expect(new Set(names).size).toBe(4);
    for (const name of names) {
      expect(name.length).toBeGreaterThan(2);
      expect(name.length).toBeLessThanOrEqual(24);
    }
  });

  it("are frozen", () => {
    expect(Object.isFrozen(MELODIES)).toBe(true);
    for (const m of MELODIES) {
      expect(Object.isFrozen(m)).toBe(true);
      expect(Object.isFrozen(m.notes)).toBe(true);
    }
  });

  describe.each(MELODIES.map((m) => [m.id, m] as const))("%s", (_id, melody) => {
    const arrangement = arrangementFor(melody)!;
    const { total } = noteStarts(melody.notes);

    it("has 28 to 48 notes", () => {
      expect(sounded(melody).length).toBeGreaterThanOrEqual(28);
      expect(melody.notes.length).toBeLessThanOrEqual(48);
    });

    it("stays in a music box range", () => {
      for (const midi of sounded(melody)) {
        expect(midi).toBeGreaterThanOrEqual(60);
        expect(midi).toBeLessThanOrEqual(91);
        expect(Number.isInteger(midi)).toBe(true);
      }
    });

    it("has positive lengths and whole bars", () => {
      for (const [, beats] of melody.notes) expect(beats).toBeGreaterThan(0);
      expect(total % arrangement.beatsPerBar).toBe(0);
      expect(total / arrangement.beatsPerBar).toBeGreaterThanOrEqual(8);
    });

    it("never ties a note across a bar line", () => {
      const { starts } = noteStarts(melody.notes);
      melody.notes.forEach(([, beats], i) => {
        const start = starts[i]!;
        const barEnd = (Math.floor(start / arrangement.beatsPerBar + 1e-9) + 1) * arrangement.beatsPerBar;
        expect(start + beats).toBeLessThanOrEqual(barEnd + 1e-9);
      });
    });

    it("loops smoothly: the last note leads back to the first", () => {
      const notes = sounded(melody);
      expect(Math.abs(notes[notes.length - 1]! - notes[0]!)).toBeLessThanOrEqual(7);
    });

    it("has a playable tempo", () => {
      expect(melody.bpm).toBeGreaterThanOrEqual(60);
      expect(melody.bpm).toBeLessThanOrEqual(140);
    });

    it("has an accompaniment of the same length, below the tune", () => {
      expect(noteStarts(arrangement.accompaniment).total).toBe(total);
      const low = Math.min(...sounded(melody));
      for (const [midi, beats] of arrangement.accompaniment) {
        expect(beats).toBeGreaterThan(0);
        if (midi === null) continue;
        expect(midi).toBeGreaterThanOrEqual(55);
        expect(midi).toBeLessThan(low);
      }
    });

    it("builds a score with both voices", () => {
      const score = buildScore(melody, arrangement);
      const notes = score.onsets.flatMap((o) => o.notes);
      const accompaniment = arrangement.accompaniment.filter(([m]) => m !== null).length;
      expect(notes).toHaveLength(sounded(melody).length + accompaniment);
      expect(score.totalBeats).toBe(total);
    });
  });

  it("have different characters", () => {
    const [lullaby, skipping, wistful, bouncy] = MELODIES;
    expect(arrangementFor(lullaby!)!.beatsPerBar).toBe(3);
    expect(skipping!.notes.some(([, b]) => b === 0.75)).toBe(true);
    const slowest = Math.min(...MELODIES.map((m) => m.bpm));
    expect(wistful!.bpm).toBe(slowest);
    const density = (m: Melody) => sounded(m).length / noteStarts(m.notes).total;
    expect(density(bouncy!)).toBeGreaterThan(density(lullaby!));
    expect(density(bouncy!)).toBeGreaterThan(density(wistful!));
  });

  it("are not transpositions or copies of each other", () => {
    const shape = (m: Melody) => {
      const n = sounded(m);
      return n.slice(1, 9).map((x, i) => x - n[i]!).join(",");
    };
    expect(new Set(MELODIES.map(shape)).size).toBe(4);
  });
});

describe("arrangementFor", () => {
  const lullaby = MELODIES[0]!;

  it("recognises our own tunes, even after a JSON round trip", () => {
    expect(arrangementFor(lullaby)).toBeDefined();
    const copy = JSON.parse(JSON.stringify(lullaby)) as Melody;
    expect(arrangementFor(copy)).toBe(arrangementFor(lullaby));
  });

  it("does not dress an edited or unknown melody", () => {
    const edited: Melody = { ...lullaby, notes: [...lullaby.notes.slice(1)] };
    expect(arrangementFor(edited)).toBeUndefined();
    expect(arrangementFor({ id: "x", name: "X", bpm: 90, notes: [[72, 1]] })).toBeUndefined();
  });
});
