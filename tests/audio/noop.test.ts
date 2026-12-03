/** Node has no Web Audio: everything must be a quiet no-op that never throws. */
import { describe, expect, it } from "vitest";
import { MELODIES, createMusicBox, createPaperSfx, setMuted, unlockAudio } from "../../src/audio";
import { BEAT_DISTANCE } from "../../src/audio/score";

describe("without Web Audio", () => {
  it("imports without touching window or AudioContext", () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined");
    expect(typeof (globalThis as { AudioContext?: unknown }).AudioContext).toBe("undefined");
  });

  it("unlocks and mutes quietly", async () => {
    await expect(unlockAudio()).resolves.toBeUndefined();
    await expect(unlockAudio()).resolves.toBeUndefined();
    expect(() => setMuted(true)).not.toThrow();
    expect(() => setMuted(false)).not.toThrow();
  });

  it("music box methods are no-ops that still keep the crank's place", async () => {
    const box = createMusicBox();
    expect(box.position).toBe(0);
    box.crank(1);
    expect(box.position).toBe(0);
    box.setMelody(MELODIES[0]!);
    box.crank(BEAT_DISTANCE * 6);
    expect(box.position).toBeCloseTo(6 / 48, 9);
    for (const bad of [Number.NaN, -1, 0, Number.POSITIVE_INFINITY]) box.crank(bad);
    expect(box.position).toBeCloseTo(6 / 48, 9);
    await expect(box.playThrough()).resolves.toBeUndefined();
    box.stop();
    box.rewind();
    expect(box.position).toBe(0);
  });

  it("paper effects are no-ops", async () => {
    const sfx = createPaperSfx();
    expect(() => {
      sfx.tear(0.5);
      sfx.tear(Number.NaN);
      sfx.rip();
      sfx.ribbon();
      sfx.lid();
      sfx.pop();
      sfx.tissue();
      sfx.shimmer();
      sfx.ambience(true);
      sfx.ambience(false);
    }).not.toThrow();
    // Nothing was asked for, so there is nothing to wait on.
    await expect(sfx.whenLoaded()).resolves.toBeUndefined();
  });
});
