/**
 * Pure music-box logic: which notes sound for a given turn of the crank, and
 * when. No DOM and no Web Audio here, so all of it runs under Node tests.
 */
import type { Melody } from "./contract";

/** Tear distance (normalised paper units) that turns the cylinder by one beat. */
export const BEAT_DISTANCE = 0.07;
/** Most onsets one crank() call may sound; a bigger jump keeps only the latest. */
export const MAX_ONSETS_PER_CRANK = 5;
/** Seconds between onsets crossed in one crank() call. Also the minimum gap between crank notes. */
export const CRANK_STAGGER = 0.03;
/** How far crank notes may queue ahead of real time before the oldest are dropped. */
export const CRANK_MAX_LAG = 0.12;
/** playThrough() eases off over the last few beats, like a spring winding down. */
export const RITARDANDO_BEATS = 3;
/** Tempo at the very last beat is this much slower (0.3 = 30% longer beats). */
export const RITARDANDO_AMOUNT = 0.3;

export const MELODY_VELOCITY = 1;
export const ACCOMPANIMENT_VELOCITY = 0.42;
export const DOWNBEAT_ACCENT = 1.1;
const DEFAULT_BPM = 100;
/** Comfortable music-box compass; melodies outside it are moved by octaves. */
const COMFORT_LOW = 65;
const COMFORT_HIGH = 96;

export type Line = ReadonlyArray<readonly [number | null, number]>;

/** A second voice under one of our own tunes. */
export interface Arrangement {
  /** Bar length in beats, used for downbeat accents. */
  beatsPerBar: number;
  /** Same shape and total length as the tune: [midi or null, beats]. */
  accompaniment: Line;
}

export interface ScoreNote {
  readonly midi: number;
  readonly velocity: number;
}

/** Every note that starts on one beat: one row of pins on the cylinder. */
export interface Onset {
  readonly beat: number;
  readonly notes: readonly ScoreNote[];
}

export interface Score {
  /** Sorted by beat, no two on the same beat. */
  readonly onsets: readonly Onset[];
  readonly totalBeats: number;
  readonly bpm: number;
}

export const EMPTY_SCORE: Score = { onsets: [], totalBeats: 0, bpm: DEFAULT_BPM };

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function isLength(beats: number): boolean {
  return Number.isFinite(beats) && beats > 0;
}

/** Start beat of every entry (rests included) and the line's total length. */
export function noteStarts(line: Line): { starts: number[]; total: number } {
  const starts: number[] = [];
  let beat = 0;
  for (const [, beats] of line) {
    starts.push(beat);
    if (isLength(beats)) beat += beats;
  }
  return { starts, total: beat };
}

interface PlacedNote {
  beat: number;
  midi: number;
}

function soundedNotes(line: Line): { notes: PlacedNote[]; total: number } {
  const { starts, total } = noteStarts(line);
  const notes: PlacedNote[] = [];
  line.forEach(([midi, beats], i) => {
    const beat = starts[i];
    if (midi === null || !Number.isFinite(midi) || !isLength(beats) || beat === undefined) return;
    notes.push({ beat, midi });
  });
  return { notes, total };
}

/** Octaves to move a tune so it sits in the music box's compass (0 if it already does). */
export function octaveShift(midis: readonly number[]): number {
  if (midis.length === 0) return 0;
  const lo = Math.min(...midis);
  const hi = Math.max(...midis);
  let shift = 0;
  while (lo + shift < COMFORT_LOW && hi + shift + 12 <= COMFORT_HIGH) shift += 12;
  while (hi + shift > COMFORT_HIGH && lo + shift - 12 >= COMFORT_LOW) shift -= 12;
  return shift;
}

function safeBpm(bpm: number): number {
  return Number.isFinite(bpm) && bpm > 0 ? Math.min(400, Math.max(20, bpm)) : DEFAULT_BPM;
}

/** Rounds away float dust so notes summed from different lines share a beat. */
function beatKey(beat: number): number {
  return Math.round(beat * 1e6) / 1e6;
}

function isDownbeat(beat: number, beatsPerBar: number): boolean {
  const r = beat % beatsPerBar;
  return Math.min(r, beatsPerBar - r) < 1e-6;
}

/** Lays a melody (and optional accompaniment) out as rows of pins. */
export function buildScore(melody: Melody, arrangement?: Arrangement): Score {
  const bpm = safeBpm(melody.bpm);
  const lead = soundedNotes(melody.notes);
  if (!(lead.total > 0) || lead.notes.length === 0) return { ...EMPTY_SCORE, bpm };

  const shift = octaveShift(lead.notes.map((n) => n.midi));
  const byBeat = new Map<number, ScoreNote[]>();
  const bar = arrangement && arrangement.beatsPerBar > 0 ? arrangement.beatsPerBar : 0;
  const add = (beat: number, midi: number, velocity: number) => {
    const m = midi + shift;
    if (m < 21 || m > 120) return;
    const key = beatKey(beat);
    const v = bar && isDownbeat(key, bar) ? velocity * DOWNBEAT_ACCENT : velocity;
    const row = byBeat.get(key);
    if (row) row.push({ midi: m, velocity: v });
    else byBeat.set(key, [{ midi: m, velocity: v }]);
  };

  for (const n of lead.notes) add(n.beat, n.midi, MELODY_VELOCITY);
  if (arrangement) {
    const acc = soundedNotes(arrangement.accompaniment);
    if (Math.abs(acc.total - lead.total) < 1e-6) {
      for (const n of acc.notes) add(n.beat, n.midi, ACCOMPANIMENT_VELOCITY);
    }
  }

  const onsets = [...byBeat.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([beat, notes]) => ({ beat, notes }));
  return { onsets, totalBeats: lead.total, bpm };
}

export interface CrankStep {
  /** New cylinder position in beats, in [0, totalBeats). */
  cursor: number;
  /** Indices into score.onsets, in the order they were crossed. */
  crossed: number[];
  /** Onsets crossed but left out because of `limit`. */
  skipped: number;
}

function firstOnsetFrom(onsets: readonly Onset[], beat: number): number {
  let lo = 0;
  let hi = onsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const o = onsets[mid];
    if (o !== undefined && o.beat < beat) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Turns the cylinder from `cursor` by `beats`. An onset is crossed when it lies
 * in [cursor, cursor + beats), wrapping at the end, so splitting one turn into
 * many smaller ones crosses exactly the same onsets in the same order.
 * Only the last `limit` crossings are returned.
 */
export function crankScore(score: Score, cursor: number, beats: number, limit = Infinity): CrankStep {
  const total = score.totalBeats;
  const { onsets } = score;
  const n = onsets.length;
  let pos = Number.isFinite(cursor) && cursor > 0 && total > 0 ? cursor % total : 0;
  if (!(beats > 0) || !Number.isFinite(beats) || !(total > 0) || n === 0) {
    return { cursor: pos, crossed: [], skipped: 0 };
  }

  let remaining = beats;
  let skipped = 0;
  // Whole turns beyond the last two cannot survive the limit: skip them unwalked.
  if (Number.isFinite(limit) && remaining > 2 * total) {
    const turns = Math.floor(remaining / total) - 1;
    remaining -= turns * total;
    skipped += turns * n;
  }

  const crossed: number[] = [];
  let i = firstOnsetFrom(onsets, pos);
  while (remaining > 0) {
    const end = Math.min(total, pos + remaining);
    for (let o = onsets[i]; o !== undefined && o.beat < end; o = onsets[++i]) crossed.push(i);
    if (end < total) {
      pos = end;
      remaining = 0;
    } else {
      remaining -= total - pos;
      pos = 0;
      i = 0;
    }
  }

  const keep = Math.max(0, Math.floor(limit));
  if (crossed.length > keep) {
    skipped += crossed.length - keep;
    crossed.splice(0, crossed.length - keep);
  }
  return { cursor: pos, crossed, skipped };
}

/**
 * Times for `count` onsets crossed by one crank call: in order, `stagger`
 * apart, never sooner than `stagger` after the previous call's last note, and
 * never more than `maxLag` ahead of `now`. When they would not all fit, the
 * earliest are dropped (the latest are nearest to where the paper is now);
 * if the queue is already full, all of them are.
 */
export function planBurst(
  count: number,
  now: number,
  lastTime: number,
  stagger = CRANK_STAGGER,
  maxLag = CRANK_MAX_LAG,
): { times: number[]; dropped: number } {
  if (count <= 0) return { times: [], dropped: 0 };
  const start = Math.max(now, lastTime + stagger);
  const room = Math.floor((now + maxLag - start) / stagger + 1e-6) + 1;
  const keep = Math.max(0, Math.min(count, room));
  const times: number[] = [];
  for (let k = 0; k < keep; k++) times.push(start + k * stagger);
  return { times, dropped: count - keep };
}

/** Seconds from the start of a play-through to `beat`, including the final ritardando. */
export function beatTime(beat: number, totalBeats: number, secondsPerBeat: number): number {
  const from = Math.max(0, totalBeats - RITARDANDO_BEATS);
  if (beat <= from) return beat * secondsPerBeat;
  const span = totalBeats - from;
  const u = beat - from;
  // Beat length grows as 1 + k(u/span)^2; this is its integral.
  return (from + u + (RITARDANDO_AMOUNT * u * u * u) / (3 * span * span)) * secondsPerBeat;
}

/** Piecewise-linear lookup of y at x; xs must be ascending. Clamps at both ends. */
export function interpolate(xs: readonly number[], ys: readonly number[], x: number): number {
  const n = Math.min(xs.length, ys.length);
  if (n === 0) return 0;
  const x0 = xs[0] ?? 0;
  if (x <= x0) return ys[0] ?? 0;
  if (x >= (xs[n - 1] ?? 0)) return ys[n - 1] ?? 0;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((xs[mid] ?? 0) <= x) lo = mid;
    else hi = mid;
  }
  const xa = xs[lo] ?? 0;
  const xb = xs[hi] ?? 0;
  const ya = ys[lo] ?? 0;
  const yb = ys[hi] ?? 0;
  return xb > xa ? ya + ((x - xa) / (xb - xa)) * (yb - ya) : ya;
}
