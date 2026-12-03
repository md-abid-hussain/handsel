/**
 * Recorded tunes: which melodies have one, that only the tune about to be
 * heard is fetched, that it plays when it is there, and that the music box
 * plays the notes whenever it is not.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { MELODIES, createMusicBox, setMuted, unlockAudio } from "../../src/audio";
import type { Melody } from "../../src/audio/contract";
import { FRESH_WAIT_MS } from "../../src/audio/musicBox";
import { RECORDED_TUNES, createTuneRecordings, recordingFor, tuneFile } from "../../src/audio/recordings";
import { MELODY_IDS } from "../../shared/gift";
import { FakeAudioContext, FakeBuffer, FakeBufferSource, FakeCompressor, FakeGain } from "./fakeAudio";

const RATE = 48000;
const TUNE_SECONDS = 3;

/** A fake recording: three seconds of a quiet tone. */
function recordingBuffer(): FakeBuffer {
  const b = new FakeBuffer(1, RATE * TUNE_SECONDS, RATE);
  const data = b.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / RATE);
  return b;
}

const decoded = new Map<ArrayBuffer, FakeBuffer>();

/** The strict fake, plus decoding: bytes made by `bytesFor` decode, anything else fails. */
class DecodingContext extends FakeAudioContext {
  decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> {
    const buffer = decoded.get(data);
    return buffer ? Promise.resolve(buffer) : Promise.reject(new Error("EncodingError"));
  }
}

function bytesFor(): ArrayBuffer {
  const bytes = new ArrayBuffer(16);
  decoded.set(bytes, recordingBuffer());
  return bytes;
}

vi.stubGlobal("AudioContext", DecodingContext);
afterAll(() => {
  vi.unstubAllGlobals();
});

let engineCtx: FakeAudioContext | null = null;

/** The app's one context, made by unlockAudio() (the loading tests make throwaway ones). */
function ctx(): FakeAudioContext {
  if (!engineCtx) throw new Error("no context yet");
  return engineCtx;
}

const byId = (id: string): Melody => MELODIES.find((m) => m.id === id)!;

/** A loader the test answers by hand. */
function manualLoader() {
  const calls: Array<{ url: string; resolve: (b: ArrayBuffer) => void; reject: (e: unknown) => void }> = [];
  const loader = vi.fn(
    (url: string) =>
      new Promise<ArrayBuffer>((resolve, reject) => {
        calls.push({ url, resolve, reject });
      }),
  );
  return { loader, calls };
}

/** Lets promise chains (fetch, decode, bookkeeping) run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

/** Sources playing a recorded tune, as opposed to the music box's own pin ticks and tines. */
function recordedSources(from: number): FakeBufferSource[] {
  return ctx()
    .nodes.slice(from)
    .filter((n): n is FakeBufferSource => n instanceof FakeBufferSource && n.buffer?.duration === TUNE_SECONDS);
}

function musicBoxNotes(from: number): number {
  return ctx()
    .nodes.slice(from)
    .filter((n) => n instanceof FakeBufferSource && (n as FakeBufferSource).buffer?.duration !== TUNE_SECONDS).length;
}

describe("which tunes have recordings", () => {
  it("is exactly the four ready-made tunes, by their saved ids", () => {
    expect([...RECORDED_TUNES].sort()).toEqual([...MELODY_IDS].sort());
    for (const id of MELODY_IDS) expect(tuneFile(id)).toBe(`tune-${id}.mp3`);
  });

  it("matches our melodies, and copies of them that came back from a saved gift", () => {
    for (const m of MELODIES) {
      expect(recordingFor(m)).toBe(m.id);
      expect(recordingFor(JSON.parse(JSON.stringify(m)) as Melody)).toBe(m.id);
    }
  });

  it("has none for a written tune, an edited melody or an unknown id", () => {
    const lullaby = byId("lullaby");
    expect(recordingFor({ id: "written", name: "Written for Sam", bpm: 90, notes: [[72, 1]] })).toBeNull();
    expect(recordingFor({ ...lullaby, notes: [[60, 1], ...lullaby.notes.slice(1)] })).toBeNull();
    expect(recordingFor({ ...lullaby, id: "polka" })).toBeNull();
    expect(recordingFor(null)).toBeNull();
  });
});

describe("loading recordings", () => {
  it("fetches only what it is asked for, once, and keeps the result", async () => {
    const { loader, calls } = manualLoader();
    const bank = createTuneRecordings({ loader, baseUrl: "/audio/" });
    const fake = new DecodingContext() as unknown as BaseAudioContext;
    expect(bank.state("wistful")).toBe("idle");
    const job = bank.load("wistful", fake);
    void bank.load("wistful", fake);
    await settle();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(calls[0]?.url).toBe("/audio/tune-wistful.mp3");
    expect(bank.state("wistful")).toBe("loading");
    calls[0]?.resolve(bytesFor());
    await job;
    expect(bank.state("wistful")).toBe("ready");
    expect(bank.get("wistful")?.buffer.duration).toBe(TUNE_SECONDS);
    await bank.load("wistful", fake);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(bank.requested).toEqual(["/audio/tune-wistful.mp3"]);
  });

  it("marks a file that will not fetch or decode as failed, without throwing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fake = new DecodingContext() as unknown as BaseAudioContext;
    const missing = createTuneRecordings({ loader: () => Promise.reject(new Error("HTTP 404")), baseUrl: "/a/" });
    await expect(missing.load("bouncy", fake)).resolves.toBeUndefined();
    expect(missing.state("bouncy")).toBe("failed");
    expect(missing.get("bouncy")).toBeNull();
    const garbled = createTuneRecordings({ loader: () => Promise.resolve(new ArrayBuffer(8)), baseUrl: "/a/" });
    await garbled.load("bouncy", fake);
    expect(garbled.state("bouncy")).toBe("failed");
    warn.mockRestore();
  });

  it("never requests a written tune or an unknown id", async () => {
    const { loader } = manualLoader();
    const bank = createTuneRecordings({ loader, baseUrl: "/audio/" });
    const fake = new DecodingContext() as unknown as BaseAudioContext;
    await bank.load("written", fake);
    await bank.load("../secrets", fake);
    expect(loader).not.toHaveBeenCalled();
  });

  it("does not try to fetch where there is nothing to fetch from (Node)", async () => {
    const bank = createTuneRecordings();
    await bank.load("lullaby", new DecodingContext() as unknown as BaseAudioContext);
    expect(bank.state("lullaby")).toBe("failed");
    expect(bank.requested).toEqual([]);
  });
});

describe("the music box with recordings", () => {
  const { loader, calls } = manualLoader();
  const recordings = createTuneRecordings({ loader, baseUrl: "/audio/" });
  const box = createMusicBox({ recordings });

  it("fetches nothing for choosing a tune, and only that tune once opening starts", async () => {
    box.setMelody(byId("lullaby")); // the app's default, set at import
    box.setMelody(byId("wistful")); // the gift's own tune
    await settle();
    expect(loader).not.toHaveBeenCalled();
    // The ribbon is pulled before the first tap has built the engine: wait for it.
    box.prepare();
    await settle();
    expect(loader).not.toHaveBeenCalled();
    const before = FakeAudioContext.instances.length;
    await unlockAudio();
    engineCtx = FakeAudioContext.instances[before] ?? null;
    await settle();
    expect(calls.map((c) => c.url)).toEqual(["/audio/tune-wistful.mp3"]);
    box.prepare();
    await settle();
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("plays the music box instead when the lid lifts before the recording has arrived", async () => {
    ctx().advance(0.01);
    const from = ctx().nodes.length;
    const done = box.playThrough();
    expect(musicBoxNotes(from)).toBeGreaterThan(0);
    expect(recordedSources(from)).toEqual([]);
    box.stop();
    await done;
  });

  it("plays the recording once it is there, through the tune level into the master", async () => {
    calls[0]?.resolve(bytesFor());
    await settle();
    expect(recordings.state("wistful")).toBe("ready");
    const from = ctx().nodes.length;
    let finished = false;
    void box.playThrough().then(() => {
      finished = true;
    });
    const [source] = recordedSources(from);
    expect(source).toBeDefined();
    expect(musicBoxNotes(from)).toBe(0);
    expect(source!.startTime).toBeGreaterThanOrEqual(ctx().currentTime);
    expect(source!.startTime! - ctx().currentTime).toBeLessThan(0.5);
    // Source -> its own fader -> the tune level -> the master (which mutes) -> limiter.
    const fader = [...source!.outputs][0] as FakeGain;
    const tuneLevel = [...fader.outputs][0] as FakeGain;
    const master = [...tuneLevel.outputs][0] as FakeGain;
    expect(fader).toBeInstanceOf(FakeGain);
    expect(tuneLevel.gain.value).toBeLessThan(1);
    expect([...master.outputs].some((n) => n instanceof FakeCompressor)).toBe(true);

    ctx().advance(TUNE_SECONDS / 2);
    expect(box.position).toBeGreaterThan(0.4);
    expect(box.position).toBeLessThan(0.6);
    ctx().advance(TUNE_SECONDS);
    await settle();
    expect(finished).toBe(true);
    expect(box.position).toBe(0);
    expect(source!.outputs.size).toBe(0);
    expect(fader.outputs.size).toBe(0);
  });

  it("is muted by the master like everything else", () => {
    const from = ctx().nodes.length;
    setMuted(true);
    void box.playThrough();
    const [source] = recordedSources(from);
    const fader = [...source!.outputs][0] as FakeGain;
    const master = [...([...fader.outputs][0] as FakeGain).outputs][0] as FakeGain;
    expect(master.gain.events.at(-1)?.value).toBe(0);
    setMuted(false);
    expect(master.gain.events.at(-1)?.value).toBe(1);
    box.stop();
  });

  it("stop() fades the recording out and stops it", async () => {
    ctx().advance(1);
    const from = ctx().nodes.length;
    const done = box.playThrough();
    const [source] = recordedSources(from);
    ctx().advance(1);
    box.stop();
    await done;
    expect(source!.stopTime).toBeGreaterThan(ctx().currentTime);
    expect(source!.stopTime).toBeLessThan(ctx().currentTime + 0.5);
    const fader = [...source!.outputs][0] as FakeGain;
    expect(fader.gain.events.at(-1)).toMatchObject({ type: "linear", value: 0 });
    ctx().advance(1);
    expect(ctx().live.has(source!)).toBe(false);
  });

  it("cranking takes over from the recording where it had got to", async () => {
    const from = ctx().nodes.length;
    const done = box.playThrough();
    const [source] = recordedSources(from);
    ctx().advance(TUNE_SECONDS / 4);
    const reached = box.position;
    box.crank(0.0001);
    await done;
    expect(source!.stopTime).toBeLessThan(Infinity);
    expect(box.position).toBeCloseTo(reached, 2);
    box.rewind();
  });

  it("waits a moment for a tune nobody had fetched yet (the Play button), then plays it", async () => {
    box.setMelody(byId("bouncy"));
    const from = ctx().nodes.length;
    const done = box.playThrough();
    await settle();
    expect(calls.at(-1)?.url).toBe("/audio/tune-bouncy.mp3");
    expect(musicBoxNotes(from)).toBe(0);
    calls.at(-1)?.resolve(bytesFor());
    await settle();
    expect(recordedSources(from)).toHaveLength(1);
    expect(musicBoxNotes(from)).toBe(0);
    box.stop();
    await done;
  });

  it("plays the music box if that fresh fetch takes too long", async () => {
    vi.useFakeTimers();
    try {
      box.setMelody(byId("skipping"));
      const from = ctx().nodes.length;
      void box.playThrough();
      await vi.advanceTimersByTimeAsync(FRESH_WAIT_MS + 10);
      expect(musicBoxNotes(from)).toBeGreaterThan(0);
      expect(recordedSources(from)).toEqual([]);
      box.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("plays the music box when the file is missing or broken, with no error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    box.setMelody(byId("lullaby"));
    box.prepare();
    await settle();
    calls.at(-1)?.reject(new Error("HTTP 404"));
    await settle();
    expect(recordings.state("lullaby")).toBe("failed");
    const from = ctx().nodes.length;
    const done = box.playThrough();
    expect(musicBoxNotes(from)).toBeGreaterThan(0);
    expect(recordedSources(from)).toEqual([]);
    box.stop();
    await expect(done).resolves.toBeUndefined();
    warn.mockRestore();
  });

  it("never fetches anything for a written tune", async () => {
    const before = loader.mock.calls.length;
    box.setMelody({ id: "written", name: "Written for Sam", bpm: 96, notes: [[72, 1], [76, 1], [79, 2]] });
    box.prepare();
    const from = ctx().nodes.length;
    const done = box.playThrough();
    await settle();
    expect(loader.mock.calls.length).toBe(before);
    expect(musicBoxNotes(from)).toBeGreaterThan(0);
    box.stop();
    await done;
  });

  it("fetched one file per tune actually wanted, never all four up front", () => {
    expect(recordings.requested).toEqual([
      "/audio/tune-wistful.mp3",
      "/audio/tune-bouncy.mp3",
      "/audio/tune-skipping.mp3",
      "/audio/tune-lullaby.mp3",
    ]);
  });
});
