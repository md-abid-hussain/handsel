/**
 * Paces what the giver sees while the box is made. Events can arrive in
 * bursts; the pen writes at a steady hand's pace (catching up if it falls
 * behind), each finished piece rests a moment, then drops into the box.
 */
import { useEffect, useRef, useState } from "react";
import type { Build } from "./draft";

export interface PlaybackState {
  /** Characters of the letter written so far. */
  letterChars: number;
  /** How many of the build's objects have landed in the box, in arrival order. */
  landed: number;
  /** 0 to 1: how far the piece being shown has been made (promises, tune). */
  progress: number;
  /** Seconds the finished piece has rested before dropping in. */
  hold: number;
}

export const PLAYBACK_START: PlaybackState = { letterChars: 0, landed: 0, progress: 0, hold: 0 };

/** Slowest pen speed, characters per second. */
const PEN_RATE = 42;
/** The pen never falls further behind than this many seconds of text. */
const CATCH_UP = 0.9;
const REST = { letter: 0.7, coupons: 0.6, musicbox: 0.6, ticket: 0 } as const;

function write(current: number, target: number, dt: number): number {
  if (current >= target) return target;
  const rate = Math.max(PEN_RATE, (target - current) / CATCH_UP);
  return Math.min(target, current + rate * dt);
}

function restThenLand(s: PlaybackState, dt: number, rest: number): PlaybackState {
  const hold = s.hold + dt;
  if (hold < rest) return { ...s, hold };
  return { ...s, landed: s.landed + 1, progress: 0, hold: 0 };
}

/**
 * One step of the clock. `holes` is how many notes the tune has, for the
 * length of the punching.
 */
export function advancePlayback(s: PlaybackState, build: Build, dt: number, holes: number): PlaybackState {
  const next = build.objects[s.landed];
  if (!next) {
    const letterPending = build.steps.letter !== "waiting" && !build.objects.some((o) => o.type === "letter");
    return letterPending ? { ...s, letterChars: write(s.letterChars, build.letter.length, dt) } : s;
  }
  switch (next.type) {
    case "letter": {
      const letterChars = write(s.letterChars, next.body.length, dt);
      const moved = { ...s, letterChars };
      return letterChars >= next.body.length ? restThenLand(moved, dt, REST.letter) : moved;
    }
    case "coupons": {
      const chars = next.promises.reduce((n, p) => n + p.length, 0);
      const seconds = Math.min(2.4, Math.max(1.1, chars / 60));
      const progress = Math.min(1, s.progress + dt / seconds);
      const moved = { ...s, progress };
      return progress >= 1 ? restThenLand(moved, dt, REST.coupons) : moved;
    }
    case "musicbox": {
      const seconds = Math.min(1.8, Math.max(0.9, holes / 16));
      const progress = Math.min(1, s.progress + dt / seconds);
      const moved = { ...s, progress };
      return progress >= 1 ? restThenLand(moved, dt, REST.musicbox) : moved;
    }
    default:
      return restThenLand(s, dt, REST.ticket);
  }
}

function same(a: PlaybackState, b: PlaybackState): boolean {
  return a.letterChars === b.letterChars && a.landed === b.landed && a.progress === b.progress && a.hold === b.hold;
}

/** Runs the clock while mounted. With `instant`, everything shows at once. */
export function usePlayback(build: Build, instant: boolean, holes: number): PlaybackState {
  const [state, setState] = useState(PLAYBACK_START);
  const latest = useRef({ build, holes, state });

  useEffect(() => {
    latest.current = { ...latest.current, build, holes };
  }, [build, holes]);

  useEffect(() => {
    if (instant) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // Long gaps (a background tab) are capped so the pen jumps ahead, not to the end.
      const dt = Math.min(0.5, Math.max(0, (now - last) / 1000));
      last = now;
      const { build: b, holes: h, state: s } = latest.current;
      const next = advancePlayback(s, b, dt, h);
      if (!same(next, s)) {
        latest.current.state = next;
        setState(next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [instant]);

  if (instant) return { letterChars: Number.MAX_SAFE_INTEGER, landed: build.objects.length, progress: 1, hold: 0 };
  return state;
}
