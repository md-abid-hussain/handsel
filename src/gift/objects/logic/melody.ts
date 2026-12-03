/**
 * The tune a gift's music box plays. Pure, so it runs in Node tests.
 */
import { type Gift, type Tune, tuneToMidi } from "../../../../shared/gift";
import type { Melody } from "../../../audio/contract";
import { MELODIES } from "../../../audio/melodies";

const CACHE_SIZE = 8;
const written = new Map<string, Melody>();

function tuneKey(tune: Tune): string {
  return `${tune.scale}|${tune.root}|${tune.bpm}|${JSON.stringify(tune.notes)}`;
}

/**
 * The gift's melody: its own written tune when it has one, otherwise the
 * ready-made melody it names.
 *
 * The same tune always gives back the same object, even from a fresh copy of
 * the gift. The music box restarts its tune whenever it is handed a different
 * object, so this lets the tearing and the crank share one place in the tune.
 */
export function giftMelody(gift: Gift): Melody {
  const { tune, melody } = gift.wrapping;
  if (tune) {
    const key = tuneKey(tune);
    const known = written.get(key);
    if (known) return known;
    const made: Melody = Object.freeze({
      id: "written",
      name: `Written for ${gift.to}`,
      bpm: tune.bpm,
      notes: Object.freeze(tuneToMidi(tune).map((n) => Object.freeze(n) as readonly [number | null, number])),
    });
    written.set(key, made);
    if (written.size > CACHE_SIZE) {
      const oldest = written.keys().next().value;
      if (oldest !== undefined) written.delete(oldest);
    }
    return made;
  }
  const ready = MELODIES.find((m) => m.id === melody) ?? MELODIES[0];
  if (!ready) throw new Error("No ready-made melodies are defined");
  return ready;
}

export interface PinLayout {
  /** One entry per distinct pitch, lowest first: the comb's teeth. */
  teeth: number[];
  /** Each sounded note: which tooth it plucks and where it sits round the cylinder (0 to 1). */
  pins: Array<{ tooth: number; at: number }>;
}

/** Where the pins sit on the music box's cylinder: one full turn plays the whole melody. */
export function pinLayout(melody: Melody): PinLayout {
  const total = melody.notes.reduce((sum, [, beats]) => sum + beats, 0);
  const teeth = [...new Set(melody.notes.flatMap(([midi]) => (midi === null ? [] : [midi])))].sort((a, b) => a - b);
  const pins: PinLayout["pins"] = [];
  let beat = 0;
  for (const [midi, beats] of melody.notes) {
    if (midi !== null && total > 0) pins.push({ tooth: teeth.indexOf(midi), at: beat / total });
    beat += beats;
  }
  return { teeth, pins };
}
