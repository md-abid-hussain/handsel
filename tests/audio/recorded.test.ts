/**
 * The recorded effects against the strict fake AudioContext, with a fake
 * decoder: lazy loading after unlock, granular tearing that follows the
 * hand, one-shots, fallbacks to the synthesised effects, and the room bed.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPaperSfx, setMuted, unlockAudio } from "../../src/audio";
import { BED_FADE_OUT } from "../../src/audio/bed";
import { SHOTS } from "../../src/audio/foley";
import { TEAR_HOLD, TEAR_HORIZON, tearLevel } from "../../src/audio/granular";
import { CORE_SAMPLES } from "../../src/audio/samples";
import {
  FakeAudioContext,
  FakeBiquad,
  FakeBuffer,
  FakeBufferSource,
  FakeGain,
  type FakeNode,
  FakeOscillator,
} from "./fakeAudio";

const LENGTHS: Record<string, number> = {
  "tear-1": 2.1,
  "tear-2": 2.1,
  "tear-3": 1.9,
  "tear-4": 2.2,
  rip: 0.75,
  ribbon: 0.7,
  lid: 0.5,
  tissue: 1,
  pop: 0.13,
  shimmer: 1.75,
  room: 6.5,
};
const DECODE_RATE = 44100;
/** Leading silence in every fake decode, like the delay an MP3 encoder adds. */
const LEAD = 0.025;

/** Decodes the fake "files" (whose bytes are just their names) into noise bursts. */
class DecodingContext extends FakeAudioContext {
  static readonly names = new Map<FakeBuffer, string>();
  decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> {
    const name = new TextDecoder().decode(data);
    if (name.startsWith("corrupt")) return Promise.reject(new Error("EncodingError: not audio"));
    const seconds = LENGTHS[name] ?? 1;
    const buffer = this.createBuffer(1, Math.round(seconds * DECODE_RATE), DECODE_RATE);
    const out = buffer.getChannelData(0);
    let s = name.length * 7919;
    for (let i = Math.round(LEAD * DECODE_RATE); i < out.length - 2000; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      out[i] = ((s / 2 ** 32) * 2 - 1) * 0.3;
    }
    DecodingContext.names.set(buffer, name);
    return Promise.resolve(buffer);
  }
}

vi.stubGlobal("AudioContext", DecodingContext);
afterAll(() => {
  vi.unstubAllGlobals();
});

/** A seeded Math.random, so grain counts are the same on every run. */
let seed = 1;
beforeEach(() => {
  seed = 12345;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

function nameOf(url: string): string {
  return url.slice(url.lastIndexOf("/") + 1, -".mp3".length);
}

/** Serves every file, except that `missing` 404 and `corrupt` fail to decode. */
function makeLoader(missing: string[] = [], corrupt: string[] = []) {
  return vi.fn((url: string): Promise<ArrayBuffer> => {
    const name = nameOf(url);
    if (missing.includes(name)) return Promise.reject(new Error(`${url}: HTTP 404`));
    const bytes = new TextEncoder().encode(corrupt.includes(name) ? `corrupt-${name}` : name);
    return Promise.resolve(bytes.buffer as ArrayBuffer);
  });
}

const loader = makeLoader();
const sfx = createPaperSfx({ loader, baseUrl: "/audio/" });

function ctx(): DecodingContext {
  const c = FakeAudioContext.instances[0];
  if (!c) throw new Error("no context yet");
  return c as DecodingContext;
}

function since<T extends FakeNode>(type: new (...args: never[]) => T, from: number): T[] {
  return ctx()
    .nodes.slice(from)
    .filter((n): n is T => n instanceof type);
}

/** Sources playing a decoded recording whose name starts with `prefix`. */
function played(from: number, prefix = ""): FakeBufferSource[] {
  return since(FakeBufferSource, from).filter((s) => {
    const name = s.buffer ? DecodingContext.names.get(s.buffer) : undefined;
    return name !== undefined && name.startsWith(prefix);
  });
}

function expectReleased(from: number): void {
  ctx().advance(5);
  expect(ctx().live.size).toBe(0);
  const wired = ctx()
    .nodes.slice(from)
    .filter((n) => n.outputs.size > 0);
  expect(wired.map((n) => n.kind)).toEqual([]);
}

/** Calls tear() every `every` seconds for `seconds`, moving the clock on; returns the call times. */
function tearFor(seconds: number, intensity: number, every = 1 / 60): number[] {
  const times: number[] = [];
  for (let t = 0; t < seconds - 1e-9; t += every) {
    times.push(ctx().currentTime);
    sfx.tear(intensity);
    ctx().advance(every);
  }
  return times;
}

/** The gain each one-shot, grain or bed pass plays into: always created right after its source. */
function envOf(src: FakeBufferSource): FakeGain {
  const env = ctx().nodes[ctx().nodes.indexOf(src) + 1];
  if (!(env instanceof FakeGain)) throw new Error("source has no envelope");
  return env;
}

/** Each tear gesture's bus: the gain created just before its high-shelf tone filter. */
function busesSince(from: number): FakeGain[] {
  const nodes = ctx().nodes;
  const buses: FakeGain[] = [];
  nodes.forEach((n, i) => {
    const prev = nodes[i - 1];
    if (i > from && n instanceof FakeBiquad && n.type === "highshelf" && prev instanceof FakeGain) buses.push(prev);
  });
  return buses;
}

function loudest(g: FakeGain): number {
  return Math.max(...g.gain.events.map((e) => e.value));
}

describe("before unlock", () => {
  it("every effect is a silent no-op and nothing is fetched", () => {
    sfx.tear(1);
    sfx.rip();
    sfx.ribbon();
    sfx.lid();
    sfx.pop();
    sfx.tissue();
    sfx.shimmer();
    sfx.ambience(true);
    sfx.ambience(false);
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(loader).not.toHaveBeenCalled();
  });
});

describe("loading", () => {
  it("starts after unlock, fetches the core set once and leaves the room bed alone", async () => {
    await unlockAudio();
    expect(ctx().state).toBe("running");
    await sfx.whenLoaded();
    const urls = loader.mock.calls.map(([url]) => url).sort();
    expect(urls).toEqual(CORE_SAMPLES.map((n) => `/audio/${n}.mp3`).sort());
    await unlockAudio();
    await sfx.whenLoaded();
    expect(loader).toHaveBeenCalledTimes(CORE_SAMPLES.length);
  });
});

describe("tearing", () => {
  it("is granular: short grains from all four recordings, from varied places and pitches", () => {
    const from = ctx().nodes.length;
    tearFor(1.5, 0.7);
    const grains = played(from, "tear");
    expect(grains.length).toBeGreaterThan(40);
    expect(played(from).length).toBe(grains.length);
    const files = new Set(grains.map((g) => DecodingContext.names.get(g.buffer!)));
    expect(files.size).toBe(4);
    expect(new Set(grains.map((g) => g.offset.toFixed(3))).size).toBeGreaterThan(grains.length * 0.9);
    expect(new Set(grains.map((g) => g.playbackRate.value)).size).toBe(grains.length);
    // One gesture, one bus: the grains run together rather than restarting.
    expect(busesSince(from)).toHaveLength(1);
    for (const g of grains) {
      expect(g.offset).toBeGreaterThanOrEqual(LEAD - 0.003);
      expect(g.stopTime - g.startTime!).toBeLessThan(0.15);
    }
    expectReleased(from);
  });

  it("grain density and level follow the intensity", () => {
    const slowFrom = ctx().nodes.length;
    tearFor(1, 0.1);
    const slow = played(slowFrom, "tear").length;
    const slowBuses = busesSince(slowFrom);
    expectReleased(slowFrom);

    const fastFrom = ctx().nodes.length;
    tearFor(1, 1);
    const fast = played(fastFrom, "tear").length;
    const fastBuses = busesSince(fastFrom);
    expectReleased(fastFrom);

    expect(slow).toBeGreaterThan(10);
    expect(fast).toBeGreaterThan(slow * 2);
    // Even sparse, slow tearing keeps one gesture going: grains are always queued ahead.
    expect(slowBuses).toHaveLength(1);
    expect(loudest(slowBuses[0]!)).toBeCloseTo(tearLevel(0.1), 5);
    expect(fastBuses).toHaveLength(1);
    expect(loudest(fastBuses[0]!)).toBeCloseTo(tearLevel(1), 5);
  });

  it("never machine-guns: the grain rate depends on time, not on how often tear() is called", () => {
    const counts: number[] = [];
    for (const every of [0.002, 1 / 60, 0.05]) {
      const from = ctx().nodes.length;
      tearFor(1, 0.5, every);
      counts.push(played(from, "tear").length);
      expectReleased(from);
    }
    const [a = 0, b = 0, c = 0] = counts;
    for (const n of [a, c]) {
      expect(n).toBeGreaterThan(b * 0.75);
      expect(n).toBeLessThan(b * 1.25);
    }
  });

  it("stops within a moment of the last call, then lets everything go", () => {
    const from = ctx().nodes.length;
    const calls = tearFor(0.5, 0.8);
    const last = calls.at(-1)!;
    ctx().advance(1);
    const grains = played(from, "tear");
    const latestStart = Math.max(...grains.map((g) => g.startTime!));
    expect(latestStart).toBeLessThanOrEqual(last + TEAR_HORIZON + 1e-9);
    expect(Math.max(...grains.map((g) => g.stopTime))).toBeLessThan(last + TEAR_HORIZON + 0.15);
    const bus = busesSince(from).at(-1)!;
    const release = bus.gain.events.filter((e) => e.type === "target" && e.value === 0).at(-1)!;
    expect(release.time).toBeGreaterThan(last + TEAR_HOLD - 0.02);
    expect(release.time).toBeLessThanOrEqual(last + TEAR_HOLD + 1e-9);
    // No new grains once the hand has stopped, however long we wait.
    const before = ctx().nodes.length;
    ctx().advance(2);
    expect(ctx().nodes.length).toBe(before);
    expectReleased(from);
  });

  it("schedules grains in order and never in the past", () => {
    const from = ctx().nodes.length;
    const calls = tearFor(0.6, 0.6, 0.013);
    const starts = played(from, "tear").map((g) => g.startTime!);
    starts.forEach((t, i) => {
      expect(t).toBeGreaterThanOrEqual(starts[i - 1] ?? 0);
      expect(t).toBeGreaterThan(calls[0]!);
    });
    expectReleased(from);
  });
});

describe("one-shots", () => {
  const shots = ["rip", "ribbon", "lid", "tissue", "pop", "shimmer"] as const;

  it.each(shots)("%s plays its recording from where the sound starts, then cleans up", (name) => {
    ctx().advance(1); // let any pop crowd settle
    const from = ctx().nodes.length;
    sfx[name]();
    const [src, ...extra] = played(from);
    expect(extra).toEqual([]);
    expect(DecodingContext.names.get(src!.buffer!)).toBe(name);
    expect(src!.offset).toBeGreaterThan(LEAD - 0.003);
    expect(src!.offset).toBeLessThanOrEqual(LEAD);
    expect(src!.startTime).toBeGreaterThanOrEqual(ctx().currentTime);
    const semitones = Math.abs(12 * Math.log2(src!.playbackRate.value));
    expect(semitones).toBeLessThanOrEqual(SHOTS[name].pitch + 1e-9);
    const env = envOf(src!);
    expect(env.gain.events[0]).toMatchObject({ type: "set", value: 0 });
    expect(env.gain.events.at(-1)).toMatchObject({ type: "linear", value: 0 });
    expect(loudest(env)).toBeGreaterThan(0);
    expectReleased(from);
  });

  it("repeats are never identical", () => {
    const from = ctx().nodes.length;
    sfx.rip();
    sfx.rip();
    const [a, b] = played(from, "rip");
    expect(a!.playbackRate.value).not.toBe(b!.playbackRate.value);
    expect(loudest(envOf(a!))).not.toBe(loudest(envOf(b!)));
    expectReleased(from);
  });

  it("a burst of pops shares the headroom", () => {
    ctx().advance(1);
    const from = ctx().nodes.length;
    for (let i = 0; i < 12; i++) sfx.pop();
    const levels = played(from, "pop").map((s) => loudest(envOf(s)));
    expect(levels).toHaveLength(12);
    expect(levels.at(-1)!).toBeLessThan(levels[0]! * 0.5);
    expectReleased(from);
  });

  it("nothing new plays while muted", () => {
    setMuted(true);
    const from = ctx().nodes.length;
    sfx.tear(1);
    sfx.rip();
    sfx.pop();
    sfx.tissue();
    sfx.shimmer();
    expect(ctx().nodes.length).toBe(from);
    setMuted(false);
  });
});

describe("fallback to the synthesised effects", () => {
  it("covers a file that will not load or decode, and warns once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const partial = createPaperSfx({ loader: makeLoader(["rip"], ["lid"]), baseUrl: "/audio/" });
    await partial.whenLoaded();
    expect(warn).toHaveBeenCalledTimes(1);

    let from = ctx().nodes.length;
    partial.rip();
    expect(played(from)).toEqual([]);
    expect(since(FakeBiquad, from).some((f) => f.type === "bandpass")).toBe(true);
    expectReleased(from);

    from = ctx().nodes.length;
    partial.lid();
    expect(played(from)).toEqual([]);
    expect(since(FakeOscillator, from).length).toBeGreaterThan(0);
    expectReleased(from);

    from = ctx().nodes.length;
    partial.ribbon();
    expect(played(from, "ribbon")).toHaveLength(1);
    expectReleased(from);
  });

  it("covers everything while the files are still on their way", () => {
    const waiting = createPaperSfx({ loader: () => new Promise<ArrayBuffer>(() => {}), baseUrl: "/audio/" });
    const from = ctx().nodes.length;
    waiting.tear(1);
    waiting.rip();
    waiting.pop();
    expect(played(from)).toEqual([]);
    expect(since(FakeBiquad, from).length).toBeGreaterThan(0);
    // No recording means no shimmer yet, rather than a stand-in.
    const quiet = ctx().nodes.length;
    waiting.shimmer();
    expect(ctx().nodes.length).toBe(quiet);
    expectReleased(from);
  });

  it("is quiet about it where there is nothing to fetch from (tests, Node)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const plain = createPaperSfx();
    await plain.whenLoaded();
    const from = ctx().nodes.length;
    plain.tear(0.8);
    expect(played(from)).toEqual([]);
    expect(since(FakeBiquad, from).length).toBeGreaterThan(0);
    expect(warn).not.toHaveBeenCalled();
    expectReleased(from);
  });
});

describe("room bed", () => {
  it("loads on first use, crossfades overlapping passes, and fades out when turned off", async () => {
    vi.useFakeTimers();
    try {
      const from = ctx().nodes.length;
      sfx.ambience(true);
      await sfx.whenLoaded();
      expect(loader).toHaveBeenLastCalledWith("/audio/room.mp3");
      for (let i = 0; i < 5; i++) await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(played(from, "room").length).toBeGreaterThan(0);

      for (let i = 0; i < 40; i++) {
        ctx().advance(0.4);
        await vi.advanceTimersByTimeAsync(400);
      }
      const passes = played(from, "room");
      expect(passes.length).toBeGreaterThanOrEqual(3);
      passes.slice(1).forEach((p, i) => {
        const prev = passes[i]!;
        // Each pass starts before the last one ends: a crossfade, never a gap.
        expect(p.startTime!).toBeLessThan(prev.stopTime);
        expect(p.startTime!).toBeGreaterThan(prev.startTime!);
      });
      for (const p of passes) expect(envOf(p).gain.events.filter((e) => e.type === "curve")).toHaveLength(2);

      sfx.ambience(true); // already playing: nothing doubles up
      const count = played(from, "room").length;
      sfx.ambience(false);
      await vi.advanceTimersByTimeAsync(5000);
      expect(played(from, "room").length).toBe(count);
      ctx().advance(BED_FADE_OUT + 0.1);
      expect(ctx().live.size).toBe(0);
      expectReleased(from);
      expect(loader.mock.calls.filter(([url]) => url.endsWith("room.mp3"))).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
