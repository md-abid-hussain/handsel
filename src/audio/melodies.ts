/**
 * The four music-box tunes. All of them were written for Tear Here; none
 * quotes or adapts an existing song.
 *
 * Notes are [midi, beats]; a beat is a quarter note in every tune. Each tune
 * also has a quiet second voice (bass and broken chords, as on a real comb)
 * that the music box adds when it recognises one of these melodies.
 */
import type { Melody } from "./contract";
import type { Arrangement, Line } from "./score";

interface Tune {
  melody: Melody;
  arrangement: Arrangement;
}

/** F major, 3/4. A rocking sigh that climbs once and settles. */
const lullaby: Tune = {
  melody: {
    id: "lullaby",
    name: "Tissue Paper Lullaby",
    bpm: 84,
    notes: [
      [81, 2], [79, 1],
      [77, 1], [82, 1], [86, 1],
      [84, 2], [82, 1],
      [81, 3],
      [81, 2], [79, 1],
      [77, 1], [79, 1], [82, 1],
      [81, 1], [79, 1], [76, 1],
      [77, 3],
      [86, 2], [88, 1],
      [89, 1], [84, 1], [81, 1],
      [82, 1], [86, 1], [84, 1],
      [79, 3],
      [81, 2], [79, 1],
      [77, 1], [82, 1], [86, 1],
      [84, 1], [79, 1], [76, 1],
      [77, 3],
    ],
  },
  arrangement: {
    beatsPerBar: 3,
    accompaniment: [
      [65, 1], [72, 1], [69, 1], // F
      [62, 1], [70, 1], [65, 1], // Bb/D
      [60, 1], [67, 1], [70, 1], // C7
      [65, 1], [72, 1], [69, 1], // F
      [65, 1], [72, 1], [69, 1], // F
      [67, 1], [70, 1], [65, 1], // Gm7
      [60, 1], [67, 1], [70, 1], // C7
      [65, 1], [69, 1], [72, 1], // F
      [62, 1], [69, 1], [65, 1], // Dm
      [65, 1], [72, 1], [69, 1], // F
      [70, 1], [65, 1], [62, 1], // Bb
      [60, 1], [64, 1], [70, 1], // C7
      [69, 1], [72, 1], [65, 1], // F/A
      [62, 1], [70, 1], [65, 1], // Bb/D
      [60, 1], [67, 1], [64, 1], // C7
      [65, 1], [69, 1], [72, 1], // F
    ],
  },
};

/** G major, 2/4. Dotted skips climbing in zigzag thirds. */
const skipping: Tune = {
  melody: {
    id: "skipping",
    name: "Ribbon Skip",
    bpm: 126,
    notes: [
      [84, 0.75], [81, 0.25], [86, 0.75], [83, 0.25],
      [88, 0.75], [84, 0.25], [91, 1],
      [90, 0.75], [86, 0.25], [88, 0.75], [84, 0.25],
      [83, 1], [81, 1],
      [84, 0.75], [81, 0.25], [86, 0.75], [83, 0.25],
      [88, 0.75], [84, 0.25], [81, 1],
      [86, 0.75], [84, 0.25], [83, 1],
      [79, 1], [83, 1],
      [88, 1], [84, 1],
      [86, 1], [83, 1],
      [84, 0.75], [81, 0.25], [83, 0.75], [79, 0.25],
      [81, 0.75], [78, 0.25], [81, 0.5], [86, 0.5],
      [84, 0.75], [81, 0.25], [86, 0.75], [83, 0.25],
      [88, 0.75], [84, 0.25], [91, 1],
      [90, 0.75], [86, 0.25], [81, 1],
      [79, 2],
    ],
  },
  arrangement: {
    beatsPerBar: 2,
    accompaniment: [
      [62, 1], [67, 1], // D7 G
      [60, 1], [67, 1], // C
      [62, 1], [60, 1], // D C
      [67, 1], [62, 1], // G D
      [62, 1], [67, 1], // D7 G
      [60, 1], [64, 1], // C Am7
      [62, 1], [67, 1], // D7 G
      [67, 1], [62, 1], // G
      [60, 1], [67, 1], // C
      [71, 1], [67, 1], // G/B
      [69, 1], [64, 1], // Am Em
      [62, 1], [66, 1], // D7
      [62, 1], [67, 1], // D7 G
      [60, 1], [67, 1], // C
      [62, 1], [66, 1], // D7
      [67, 1], [71, 1], // G
    ],
  },
};

/** A minor, 4/4, slow. Rising sixths that sigh back down; a brief lift into C major. */
const wistful: Tune = {
  melody: {
    id: "wistful",
    name: "Old Postmark",
    bpm: 76,
    notes: [
      [81, 1], [89, 2], [88, 1],
      [86, 1.5], [84, 0.5], [83, 1], [80, 1],
      [81, 1], [88, 2], [86, 1],
      [84, 1.5], [83, 0.5], [81, 2],
      [79, 1], [88, 2], [86, 1],
      [84, 1.5], [86, 0.5], [88, 1], [91, 1],
      [89, 1.5], [88, 0.5], [86, 1], [81, 1],
      [83, 1.5], [84, 0.5], [83, 1], [80, 1],
      [81, 1], [89, 2], [88, 1],
      [86, 1.5], [89, 0.5], [88, 1], [84, 1],
      [83, 1.5], [84, 0.5], [86, 1], [83, 1],
      [81, 2], [76, 2],
    ],
  },
  arrangement: {
    beatsPerBar: 4,
    accompaniment: [
      [65, 1], [72, 1], [69, 1], [72, 1], // Fmaj7
      [62, 1], [69, 1], [64, 1], [71, 1], // Dm | E
      [69, 1], [72, 1], [62, 1], [69, 1], // Am | Dm
      [64, 1], [71, 1], [69, 1], [72, 1], // E | Am
      [60, 1], [64, 1], [67, 1], [71, 1], // C | G
      [69, 1], [72, 1], [60, 1], [67, 1], // Am | C
      [65, 1], [72, 1], [62, 1], [69, 1], // F | Dm
      [64, 1], [71, 1], [68, 1], [71, 1], // E
      [65, 1], [72, 1], [69, 1], [72, 1], // F
      [62, 1], [69, 1], [60, 1], [64, 1], // Dm | Am/C
      [64, 1], [71, 1], [68, 1], [74, 1], // E7
      [69, 1], [72, 1], [64, 2], // Am
    ],
  },
};

/** C major, 4/4. Notes bouncing off a low pedal, then syncopated hops. */
const bouncy: Tune = {
  melody: {
    id: "bouncy",
    name: "Bubble Wrap Hop",
    bpm: 112,
    notes: [
      [88, 0.5], [79, 0.5], [84, 0.5], [79, 0.5], [86, 1], [83, 1],
      [89, 0.5], [81, 0.5], [86, 0.5], [81, 0.5], [88, 1], [84, 1],
      [91, 0.5], [88, 0.5], [84, 0.5], [88, 0.5], [86, 0.5], [84, 0.5], [81, 0.5], [83, 0.5],
      [86, 1.5], [83, 0.5], [79, 1], [null, 1],
      [81, 0.5], [84, 1], [81, 0.5], [88, 1], [86, 1],
      [79, 0.5], [83, 1], [79, 0.5], [86, 1], [84, 1],
      [77, 0.5], [81, 0.5], [84, 0.5], [89, 0.5], [88, 0.5], [84, 0.5], [86, 0.5], [83, 0.5],
      [84, 1.5], [79, 0.5], [84, 1], [null, 1],
    ],
  },
  arrangement: {
    beatsPerBar: 4,
    accompaniment: [
      [60, 1], [64, 1], [67, 1], [71, 1], // C | G
      [62, 1], [65, 1], [60, 1], [64, 1], // Dm | C
      [60, 1], [64, 1], [67, 1], [65, 1], // C | G7
      [67, 1], [71, 1], [62, 1], [67, 1], // G
      [69, 1], [72, 1], [64, 1], [72, 1], // Am
      [67, 1], [71, 1], [62, 1], [71, 1], // G
      [65, 1], [69, 1], [67, 1], [71, 1], // F | G
      [60, 1], [64, 1], [67, 1], [64, 1], // C
    ],
  },
};

function freezeLine(line: Line): Line {
  for (const entry of line) Object.freeze(entry);
  return Object.freeze(line);
}

const TUNES: readonly Tune[] = [lullaby, skipping, wistful, bouncy].map((t) => {
  freezeLine(t.melody.notes);
  freezeLine(t.arrangement.accompaniment);
  Object.freeze(t.arrangement);
  Object.freeze(t.melody);
  return Object.freeze(t);
});

export const MELODIES: readonly Melody[] = Object.freeze(TUNES.map((t) => t.melody));

function sameNotes(a: Line, b: Line): boolean {
  if (a.length !== b.length) return false;
  return a.every((entry, i) => {
    const other = b[i];
    return other !== undefined && entry[0] === other[0] && entry[1] === other[1];
  });
}

/**
 * The second voice for one of our own tunes. Also matches a copy that has
 * travelled through JSON, but not an edited or unknown melody.
 */
export function arrangementFor(melody: Melody): Arrangement | undefined {
  const tune = TUNES.find(
    (t) => t.melody === melody || (t.melody.id === melody.id && sameNotes(t.melody.notes, melody.notes)),
  );
  return tune?.arrangement;
}
