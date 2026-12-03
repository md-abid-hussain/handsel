import { describe, expect, it } from "vitest";
import { type Gift, type Tune, tuneToMidi } from "../../shared/gift";
import { MELODIES } from "../../src/audio/melodies";
import { giftMelody, pinLayout } from "../../src/gift/objects/logic/melody";

const tune: Tune = {
  scale: "major",
  root: 60,
  bpm: 96,
  notes: [
    [0, 1], [2, 1], [4, 1], [null, 1],
    [7, 2], [4, 1], [2, 1],
    [0, 1], [-3, 1], [0, 2], [9, 0.5], [7, 1.5],
  ],
};

function gift(wrapping: Partial<Gift["wrapping"]>): Gift {
  return {
    v: 1,
    to: "Sam",
    from: "Maya",
    wrapping: { paper: "stars", ribbon: "cranberry", melody: "wistful", tune: null, ...wrapping },
    objects: [{ type: "musicbox", id: "mbox1", title: "Sam's tune" }],
  };
}

describe("giftMelody", () => {
  it("plays the gift's own tune when it has one", () => {
    const melody = giftMelody(gift({ tune }));
    expect(melody.bpm).toBe(96);
    expect(melody.notes).toEqual(tuneToMidi(tune));
    expect(melody.notes[0]).toEqual([60, 1]);
    expect(melody.notes[3]).toEqual([null, 1]);
    expect(melody.notes[8]).toEqual([55, 1]); // degree -3 is the G below the root
  });

  it("gives back the same melody object for the same tune, even from a copy", () => {
    const a = giftMelody(gift({ tune }));
    const b = giftMelody(structuredClone(gift({ tune })));
    expect(b).toBe(a);
  });

  it("gives a different melody for a different tune", () => {
    const a = giftMelody(gift({ tune }));
    const b = giftMelody(gift({ tune: { ...tune, bpm: 100 } }));
    expect(b).not.toBe(a);
    expect(b.bpm).toBe(100);
  });

  it("uses the ready-made melody it names when there is no tune", () => {
    for (const ready of MELODIES) {
      const id = ready.id as Gift["wrapping"]["melody"];
      expect(giftMelody(gift({ melody: id, tune: null }))).toBe(ready);
    }
  });
});

describe("pinLayout", () => {
  it("puts one tooth per pitch, lowest first, and one pin per sounded note", () => {
    const melody = giftMelody(gift({ tune }));
    const { teeth, pins } = pinLayout(melody);
    expect(teeth).toEqual([...teeth].sort((x, y) => x - y));
    expect(new Set(teeth).size).toBe(teeth.length);
    expect(pins.length).toBe(melody.notes.filter(([m]) => m !== null).length);
    expect(pins[0]).toEqual({ tooth: teeth.indexOf(60), at: 0 });
    for (const pin of pins) {
      expect(pin.at).toBeGreaterThanOrEqual(0);
      expect(pin.at).toBeLessThan(1);
      expect(pin.tooth).toBeGreaterThanOrEqual(0);
    }
  });
});
