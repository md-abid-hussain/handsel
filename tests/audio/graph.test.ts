/**
 * Drives the real audio code against a strict fake AudioContext: checks the
 * calls are valid, notes land when they should, and every short-lived node
 * is stopped and disconnected afterwards.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { MELODIES, createMusicBox, createPaperSfx, setMuted, unlockAudio } from "../../src/audio";
import { MAX_VOICES } from "../../src/audio/musicBox";
import { BEAT_DISTANCE, CRANK_STAGGER, MAX_ONSETS_PER_CRANK } from "../../src/audio/score";
import {
  FakeAudioContext,
  FakeBufferSource,
  FakeCompressor,
  FakeConvolver,
  FakeGain,
  FakeNode,
  FakeOscillator,
  FakePanner,
} from "./fakeAudio";

vi.stubGlobal("AudioContext", FakeAudioContext);
afterAll(() => {
  vi.unstubAllGlobals();
});

const box = createMusicBox();
const sfx = createPaperSfx();
let baseline = 0;

function ctx(): FakeAudioContext {
  const c = FakeAudioContext.instances[0];
  if (!c) throw new Error("no context yet");
  return c;
}

/** Nodes created since the persistent graph was built. */
function transient(): FakeNode[] {
  return ctx().nodes.slice(baseline);
}

function created<T extends FakeNode>(type: new (...args: never[]) => T, from: number): T[] {
  return ctx()
    .nodes.slice(from)
    .filter((n): n is T => n instanceof type);
}

/** One pin tick per note, so counting music box notes is counting these. */
function noteCount(from: number): number {
  return created(FakeBufferSource, from).length;
}

function expectAllReleased(): void {
  ctx().advance(5);
  expect(ctx().live.size).toBe(0);
  const stillWired = transient().filter((n) => n.outputs.size > 0);
  expect(stillWired.map((n) => n.kind)).toEqual([]);
}

function masterGain(): FakeGain {
  const master = ctx().nodes.find(
    (n): n is FakeGain => n instanceof FakeGain && [...n.outputs].some((o) => o instanceof FakeCompressor),
  );
  if (!master) throw new Error("no master gain");
  return master;
}

describe("before unlock", () => {
  it("creates no context and makes no sound", () => {
    box.setMelody(MELODIES[0]!);
    box.crank(BEAT_DISTANCE * 2);
    sfx.tear(1);
    sfx.pop();
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(box.position).toBeCloseTo(2 / 48, 9);
    box.rewind();
  });
});

describe("unlockAudio", () => {
  it("creates one context, builds the desk and resumes it", async () => {
    await unlockAudio();
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(ctx().state).toBe("running");
    expect(ctx().nodes.some((n) => n instanceof FakeCompressor)).toBe(true);
    const convolver = ctx().nodes.find((n): n is FakeConvolver => n instanceof FakeConvolver);
    expect(convolver?.buffer?.numberOfChannels).toBe(2);
    ctx().advance(0.01); // let the priming buffer finish
    baseline = ctx().nodes.length;
  });

  it("is idempotent and resumes after an interruption", async () => {
    const calls = ctx().resumeCalls;
    await unlockAudio();
    await unlockAudio();
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(ctx().resumeCalls).toBe(calls);
    ctx().state = "interrupted";
    box.crank(BEAT_DISTANCE);
    expect(noteCount(baseline)).toBe(0);
    await unlockAudio();
    expect(ctx().state).toBe("running");
    expect(ctx().resumeCalls).toBe(calls + 1);
    box.rewind();
  });
});

describe("music box", () => {
  it("sounds a note as soon as the crank starts turning, then cleans up", () => {
    const from = ctx().nodes.length;
    box.crank(BEAT_DISTANCE * 0.2);
    // Beat 0 of the lullaby is a melody note and a bass note.
    expect(noteCount(from)).toBe(2);
    const now = ctx().currentTime;
    for (const osc of created(FakeOscillator, from)) {
      expect(osc.startTime).toBeGreaterThanOrEqual(now);
      expect(osc.startTime).toBeLessThan(now + 0.01);
      expect(osc.frequency.value).toBeGreaterThan(100);
      expect(osc.frequency.value).toBeLessThan(ctx().sampleRate / 2);
    }
    expectAllReleased();
  });

  it("staggers several notes crossed in one call, in order", () => {
    box.rewind();
    const from = ctx().nodes.length;
    const now = ctx().currentTime;
    box.crank(BEAT_DISTANCE * 3.5); // beats 0, 1, 2, 3
    const slots = created(FakeBufferSource, from).map((s) => Math.round((s.startTime! - now) / CRANK_STAGGER));
    expect([...new Set(slots)]).toEqual([0, 1, 2, 3]);
    expectAllReleased();
  });

  it("caps a huge jump instead of machine-gunning", () => {
    const from = ctx().nodes.length;
    const now = ctx().currentTime;
    box.crank(500);
    const slots = new Set(created(FakeBufferSource, from).map((s) => Math.round((s.startTime! - now) / CRANK_STAGGER)));
    expect(slots.size).toBeGreaterThan(0);
    expect(slots.size).toBeLessThanOrEqual(MAX_ONSETS_PER_CRANK);
    expectAllReleased();
  });

  it("never lets more than MAX_VOICES teeth ring at once", () => {
    // Re-plucking a ringing tooth damps it, so a real tune rarely needs the cap;
    // forty different pitches in a row do.
    box.setMelody({
      id: "chromatic",
      name: "Chromatic",
      bpm: 120,
      notes: Array.from({ length: 40 }, (_, i) => [52 + i, 1] as const),
    });
    const from = ctx().nodes.length;
    let peak = 0;
    for (let i = 0; i < 80; i++) {
      box.crank(BEAT_DISTANCE);
      ctx().advance(0.04);
      // Each voice ends in its own damper gain, feeding a panner; damping schedules a fade on it.
      const ringing = created(FakeGain, from).filter(
        (g) =>
          [...g.outputs].some((o) => o instanceof FakePanner) && !g.gain.events.some((ev) => ev.type === "target"),
      ).length;
      peak = Math.max(peak, ringing);
    }
    expect(noteCount(from)).toBeGreaterThan(MAX_VOICES * 2);
    expect(peak).toBeGreaterThanOrEqual(MAX_VOICES - 2); // the cap was really reached
    expect(peak).toBeLessThanOrEqual(MAX_VOICES);
    expectAllReleased();
  });

  it("mutes with a fade, stays silent while muted, and comes back", () => {
    setMuted(true);
    const muteEvent = masterGain().gain.events.at(-1);
    expect(muteEvent).toMatchObject({ type: "target", value: 0 });
    const from = ctx().nodes.length;
    const before = box.position;
    box.crank(BEAT_DISTANCE * 4);
    sfx.rip();
    expect(ctx().nodes.length).toBe(from);
    expect(box.position).not.toBe(before);
    setMuted(false);
    expect(masterGain().gain.events.at(-1)).toMatchObject({ type: "target", value: 1 });
    box.crank(BEAT_DISTANCE * 4);
    expect(noteCount(from)).toBeGreaterThan(0);
    expectAllReleased();
  });

  it("plays the whole tune through, in time, and rewinds", async () => {
    vi.useFakeTimers();
    try {
      const skipping = MELODIES[1]!;
      box.setMelody(skipping);
      const from = ctx().nodes.length;
      let done = false;
      void box.playThrough().then(() => {
        done = true;
      });
      const start = ctx().currentTime;
      let midway = 0;
      for (let i = 0; i < 2000 && !done; i++) {
        ctx().advance(0.025);
        await vi.advanceTimersByTimeAsync(25);
        if (ctx().currentTime - start > 7 && midway === 0) midway = box.position;
      }
      expect(done).toBe(true);
      const elapsed = ctx().currentTime - start;
      const tune = (32 * 60) / skipping.bpm;
      expect(elapsed).toBeGreaterThan(tune);
      expect(elapsed).toBeLessThan(tune + 3);
      expect(midway).toBeGreaterThan(0.3);
      expect(midway).toBeLessThan(0.7);
      // 48 tune notes plus 32 accompaniment notes.
      expect(noteCount(from)).toBe(80);
      // In order, allowing the few milliseconds of spread within one row of pins.
      const starts = created(FakeBufferSource, from).map((s) => s.startTime!);
      starts.forEach((t, i) => expect(t).toBeGreaterThan((starts[i - 1] ?? 0) - 0.005));
      expect(box.position).toBe(0);
    } finally {
      vi.useRealTimers();
    }
    expectAllReleased();
  });

  it("stop() ends a play-through at once and silences everything", async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      void box.playThrough().then(() => {
        done = true;
      });
      for (let i = 0; i < 40; i++) {
        ctx().advance(0.025);
        await vi.advanceTimersByTimeAsync(25);
      }
      box.stop();
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(true);
      expect(box.position).toBeGreaterThan(0);
      ctx().advance(0.3);
      expect(ctx().live.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
    expectAllReleased();
  });

  it("cranking during a play-through takes over from where the tune had got to", async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      void box.playThrough().then(() => {
        done = true;
      });
      for (let i = 0; i < 80; i++) {
        ctx().advance(0.025);
        await vi.advanceTimersByTimeAsync(25);
      }
      const reached = box.position;
      box.crank(0.001);
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(true);
      expect(reached).toBeGreaterThan(0.05);
      expect(box.position).toBeCloseTo(reached + 0.001 / BEAT_DISTANCE / 32, 2);
    } finally {
      vi.useRealTimers();
    }
    expectAllReleased();
  });

  it("switching melody stops the old one and starts from the top", () => {
    box.crank(BEAT_DISTANCE * 3);
    box.setMelody(MELODIES[2]!);
    expect(box.position).toBe(0);
    box.setMelody(MELODIES[2]!);
    box.crank(BEAT_DISTANCE);
    expect(box.position).toBeCloseTo(1 / 48, 9);
    expectAllReleased();
  });
});

describe("paper effects", () => {
  it("each effect plays and cleans up after itself", () => {
    for (const play of [() => sfx.tear(0.7), () => sfx.rip(), () => sfx.ribbon(), () => sfx.lid(), () => sfx.pop()]) {
      const from = ctx().nodes.length;
      play();
      expect(ctx().nodes.length).toBeGreaterThan(from);
      expectAllReleased();
    }
  });

  it("rate-limits tear() so fast input does not stack grains", () => {
    const clock = vi.spyOn(performance, "now");
    try {
      clock.mockReturnValue(100_000);
      sfx.tear(1);
      const from = ctx().nodes.length;
      sfx.tear(1);
      clock.mockReturnValue(100_010);
      sfx.tear(1);
      expect(ctx().nodes.length).toBe(from);
      clock.mockReturnValue(100_030);
      sfx.tear(1);
      expect(ctx().nodes.length).toBeGreaterThan(from);
      clock.mockReturnValue(100_060);
      const before = ctx().nodes.length;
      sfx.tear(0);
      const quiet = ctx().nodes.length - before;
      clock.mockReturnValue(100_090);
      const before2 = ctx().nodes.length;
      sfx.tear(1);
      expect(ctx().nodes.length - before2).toBeGreaterThan(quiet);
    } finally {
      clock.mockRestore();
    }
    expectAllReleased();
  });

  it("many pops in quick succession share the headroom", () => {
    const from = ctx().nodes.length;
    for (let i = 0; i < 30; i++) sfx.pop();
    const bodies = created(FakeOscillator, from);
    expect(bodies).toHaveLength(30);
    expectAllReleased();
  });

  it("never throws on odd input", () => {
    expect(() => {
      sfx.tear(Number.NaN);
      sfx.tear(-3);
      sfx.tear(42);
    }).not.toThrow();
    expectAllReleased();
  });
});
