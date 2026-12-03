import { describe, expect, it } from "vitest";
import { emptyBuild, type Build } from "../../src/make/draft";
import { PLAYBACK_START, advancePlayback, type PlaybackState } from "../../src/make/playback";
import { COUPONS, LETTER, MUSICBOX, ticket } from "./fixtures";

function tick(state: PlaybackState, build: Build, seconds: number, step = 1 / 60): PlaybackState {
  let s = state;
  for (let t = 0; t < seconds; t += step) s = advancePlayback(s, build, step, 20);
  return s;
}

describe("advancePlayback", () => {
  it("writes the streamed letter at a hand's pace before the letter is finished", () => {
    const build: Build = { ...emptyBuild(), steps: { ...emptyBuild().steps, letter: "started" }, letter: "x".repeat(200) };
    const after = tick(PLAYBACK_START, build, 0.5);
    expect(after.letterChars).toBeGreaterThan(20);
    expect(after.letterChars).toBeLessThan(200);
    expect(tick(after, build, 2.5).letterChars).toBe(200);
    expect(after.landed).toBe(0);
  });

  it("finishes the letter, lets it rest, then drops it in the box", () => {
    const body = LETTER.body;
    const build: Build = { ...emptyBuild(), objects: [LETTER] };
    const written = tick(PLAYBACK_START, build, 0.9);
    expect(written.letterChars).toBe(body.length);
    expect(written.landed).toBe(0);
    expect(tick(written, build, 0.8).landed).toBe(1);
  });

  it("makes the promises and the tune in turn, and lands tickets at once", () => {
    const build: Build = { ...emptyBuild(), objects: [COUPONS, MUSICBOX, ticket("t0000001")] };
    const promises = tick(PLAYBACK_START, build, 0.5);
    expect(promises.landed).toBe(0);
    expect(promises.progress).toBeGreaterThan(0);
    const all = tick(promises, build, 6);
    expect(all.landed).toBe(3);
  });

  it("waits while nothing new has arrived", () => {
    const build = emptyBuild();
    expect(tick(PLAYBACK_START, build, 2)).toEqual(PLAYBACK_START);
  });
});
