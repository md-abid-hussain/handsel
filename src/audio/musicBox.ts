/** The music box: tearing paper turns its crank. */
import type { Melody, MusicBox } from "./contract";
import { type Engine, audibleEngine, isMuted, reportOnce, runningEngine } from "./engine";
import { arrangementFor } from "./melodies";
import { between, clamp } from "./nodes";
import {
  BEAT_DISTANCE,
  CRANK_MAX_LAG,
  EMPTY_SCORE,
  MAX_ONSETS_PER_CRANK,
  type Score,
  type ScoreNote,
  beatTime,
  buildScore,
  crankScore,
  interpolate,
  planBurst,
} from "./score";
import { type Voice, pluckTine, ringTime } from "./tine";

/** Most teeth ringing at once; the oldest is damped to make room. */
export const MAX_VOICES = 24;
/** playThrough() schedules this far ahead of the audio clock. */
const LOOKAHEAD = 0.15;
const TICK_MS = 25;
/** Fade when stop() puts a hand on the comb. */
const STOP_FADE = 0.08;
/** Fade when a tooth is plucked again while still ringing. */
const REPLUCK_FADE = 0.02;
/** Fade for the oldest voice when MAX_VOICES are already ringing. */
const STEAL_FADE = 0.03;

interface Playback {
  readonly engine: Engine;
  readonly times: readonly number[];
  readonly beats: readonly number[];
  readonly done: number;
  readonly wallDeadline: number;
  readonly finish: (completed: boolean) => void;
  next: number;
}

/** Low teeth sit at the left of the comb, high teeth at the right. */
function panFor(midi: number): number {
  return clamp((midi - 77) / 14, -1, 1) * 0.45 + between(-0.04, 0.04);
}

export function createMusicBox(): MusicBox {
  let melody: Melody | null = null;
  let score: Score = EMPTY_SCORE;
  let cursor = 0;
  let lastCrankNote = -Infinity;
  let play: Playback | null = null;
  const voices = new Set<Voice>();
  let voicesCtx: AudioContext | null = null;

  function strike(e: Engine, note: ScoreNote, when: number): void {
    if (voicesCtx !== e.ctx) {
      // A replaced context restarts its clock; voices from the old one mean nothing now.
      voices.clear();
      voicesCtx = e.ctx;
    }
    const now = e.ctx.currentTime;
    // Oldest first: a Set iterates in insertion order.
    const ringing: Voice[] = [];
    for (const v of voices) {
      if (v.end <= now + STEAL_FADE * 2) continue; // gone, or already on its way out
      // A pin meeting a tooth that is still ringing stops it first, as on a real comb.
      if (v.midi === note.midi && v.start < when) v.damp(when, REPLUCK_FADE);
      else ringing.push(v);
    }
    for (let i = 0; i <= ringing.length - MAX_VOICES; i++) ringing[i]?.damp(now, STEAL_FADE);
    const voice = pluckTine(
      e,
      { midi: note.midi, when, velocity: note.velocity * between(0.92, 1.04), pan: panFor(note.midi) },
      (v) => voices.delete(v),
    );
    voices.add(voice);
  }

  function strikeOnset(e: Engine, index: number, when: number): void {
    const onset = score.onsets[index];
    if (!onset) return;
    // Pins in one row are never perfectly aligned: a few milliseconds of spread.
    for (const note of onset.notes) strike(e, note, when + between(0, 0.004));
  }

  /** Silences notes scheduled but not yet sounding; optionally fades the ringing ones too. */
  function silence(fadeRinging: number | null): void {
    const e = runningEngine();
    if (!e) return;
    const now = e.ctx.currentTime;
    for (const v of voices) {
      if (v.start > now + 0.005) v.cancel();
      else if (fadeRinging !== null) v.damp(now, fadeRinging);
    }
  }

  function playbackBeat(p: Playback): number {
    const t = p.engine.ctx.currentTime;
    return interpolate(p.times, p.beats, t);
  }

  /** Ends a play-through early, leaving the crank where the tune had got to. */
  function interrupt(): void {
    const p = play;
    if (!p) return;
    const beat = playbackBeat(p);
    cursor = beat >= score.totalBeats ? 0 : beat;
    p.finish(false);
  }

  function setMelody(next: Melody): void {
    if (next === melody) return;
    stop();
    melody = next;
    score = buildScore(next, arrangementFor(next));
    cursor = 0;
  }

  function crank(distance: number): void {
    if (!(distance > 0) || !Number.isFinite(distance)) return;
    if (play) {
      // The hand takes over: keep what is ringing, drop what was queued.
      interrupt();
      silence(null);
    }
    const step = crankScore(score, cursor, distance / BEAT_DISTANCE, MAX_ONSETS_PER_CRANK);
    cursor = step.cursor;
    const e = audibleEngine();
    if (!e || step.crossed.length === 0) return;
    const now = e.ctx.currentTime;
    // A fresh context restarts its clock at zero; forget times from an old one.
    const last = lastCrankNote <= now + CRANK_MAX_LAG ? lastCrankNote : -Infinity;
    const { times } = planBurst(step.crossed.length, now, last);
    const kept = step.crossed.slice(step.crossed.length - times.length);
    kept.forEach((index, k) => strikeOnset(e, index, times[k] ?? now));
    lastCrankNote = times[times.length - 1] ?? last;
  }

  function playThrough(): Promise<void> {
    stop();
    const e = runningEngine();
    const { onsets, totalBeats, bpm } = score;
    if (!e || onsets.length === 0) return Promise.resolve();

    const spb = 60 / bpm;
    const t0 = e.ctx.currentTime + 0.06;
    const times = onsets.map((o) => t0 + beatTime(o.beat, totalBeats, spb));
    const endOfTune = t0 + beatTime(totalBeats, totalBeats, spb);
    const lastOnset = onsets[onsets.length - 1];
    const lastTime = times[times.length - 1] ?? t0;
    const done = Math.max(endOfTune, lastTime + (lastOnset ? ringTime(lastOnset.notes[0]?.midi ?? 72) : 1.5));
    const timeline = [...times, endOfTune];
    const beats = [...onsets.map((o) => o.beat), totalBeats];
    cursor = 0;

    return new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setInterval> | undefined;
      const p: Playback = {
        engine: e,
        times: timeline,
        beats,
        done,
        // If the clock stalls (context suspended for good), give up rather than hang.
        wallDeadline: performance.now() + (done - e.ctx.currentTime + 4) * 1000,
        next: 0,
        finish: (completed) => {
          if (timer !== undefined) clearInterval(timer);
          if (play === p) play = null;
          if (completed) cursor = 0;
          resolve();
        },
      };
      const tick = () => {
        if (play !== p) return;
        try {
          const ctx = e.ctx;
          if (ctx.state === "closed" || performance.now() > p.wallDeadline) {
            p.finish(false);
            return;
          }
          const now = ctx.currentTime;
          while (p.next < onsets.length) {
            const t = times[p.next] ?? Infinity;
            if (t >= now + LOOKAHEAD) break;
            const index = p.next;
            p.next += 1;
            // Notes missed while timers were throttled are skipped, not bunched up.
            if (t < now - 0.03 || isMuted()) continue;
            strikeOnset(e, index, Math.max(t, now));
          }
          if (now >= p.done) p.finish(true);
        } catch (err) {
          reportOnce(err);
          p.finish(false);
        }
      };
      play = p;
      timer = setInterval(tick, TICK_MS);
      tick();
    });
  }

  function stop(): void {
    interrupt();
    silence(STOP_FADE);
  }

  function rewind(): void {
    if (play) {
      play.finish(false);
      silence(null);
    }
    cursor = 0;
  }

  /** Public methods never throw: sound is a nicety, not a reason to break the page. */
  function guard<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
    return (...args) => {
      try {
        fn(...args);
      } catch (err) {
        reportOnce(err);
      }
    };
  }

  return {
    setMelody: guard(setMelody),
    crank: guard(crank),
    playThrough: () => {
      try {
        return playThrough();
      } catch (err) {
        reportOnce(err);
        return Promise.resolve();
      }
    },
    get position() {
      const total = score.totalBeats;
      if (!(total > 0)) return 0;
      const beat = play ? playbackBeat(play) : cursor;
      return clamp(beat / total, 0, 1);
    },
    rewind: guard(rewind),
    stop: guard(stop),
  };
}
