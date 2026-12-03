/**
 * Recorded effects: the small MP3s in public/audio (generated with ElevenLabs
 * for this project; see public/audio/CREDITS.md). They are fetched and
 * decoded only after the first unlock, and measured once decoded so they can
 * be played well: where each really starts (MP3 encoders put a little silence
 * in front), where it has died away, how loud it is, and where a grain of
 * tearing can be cut from.
 *
 * Nothing here touches the network, `window` or an AudioContext at import.
 */

/** The four recorded tears the granular player draws from. */
export const TEAR_FILES = ["tear-1", "tear-2", "tear-3", "tear-4"] as const;
export const SAMPLE_NAMES = [...TEAR_FILES, "rip", "ribbon", "lid", "tissue", "pop", "shimmer", "room"] as const;
export type SampleName = (typeof SAMPLE_NAMES)[number];
/** Loaded straight after unlock. The room bed is only fetched if it is asked for. */
export const CORE_SAMPLES: readonly SampleName[] = SAMPLE_NAMES.filter((n) => n !== "room");

/** Longest stretch of a recording one tear grain can use (its length times its pitch). */
export const TEAR_GRAIN_SPAN = 0.15;

/** Analysis frame. */
const WINDOW = 0.01;
/** Below this a recording counts as silent. */
const SILENT = 1e-4;
/** A sound starts at its first sample above this fraction of its peak (-30 dB)... */
const START_FRACTION = 0.03;
/** ...less this much, so the attack is kept whole. */
const START_LEAD = 0.002;
/** It has died away once its frames stay below this fraction of the loudest frame (-50 dB). */
const END_FRACTION = 0.003;
/** Frames within 20 dB of the loudest make up the "loud part" its level is measured on. */
const LOUD_FRACTION = 0.1;
/** Grains start only where a frame is within 8 dB of that level... */
const SPOT_FRACTION = 0.4;
/** ...and stay within 14 dB of it for the whole grain, so no grain carries a gap. */
const SPOT_FLOOR = 0.2;

export interface SampleInfo {
  /** Seconds into the buffer where the sound begins. */
  readonly start: number;
  /** Seconds into the buffer where it has died away. */
  readonly end: number;
  /** Largest absolute sample. */
  readonly peak: number;
  /** RMS of its loud part. */
  readonly rms: number;
  /** Offsets (seconds) a grain may start from: loud, with `grainSpan` of sound after. */
  readonly spots: readonly number[];
}

export interface Sample extends SampleInfo {
  readonly name: SampleName;
  readonly buffer: AudioBuffer;
}

/** Measures one channel of a decoded recording; null if it is silent or too short to use. */
export function analyseSample(data: Float32Array, rate: number, grainSpan = 0): SampleInfo | null {
  const n = data.length;
  if (!(rate > 0) || n < rate * 0.02) return null;
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(data[i] ?? 0));
  if (!(peak > SILENT)) return null;

  let first = 0;
  while (first < n && Math.abs(data[first] ?? 0) < peak * START_FRACTION) first++;
  const start = Math.max(0, first / rate - START_LEAD);

  const size = Math.max(1, Math.round(rate * WINDOW));
  const frames = Math.ceil(n / size);
  const level = new Float64Array(frames);
  let loudest = 0;
  for (let f = 0; f < frames; f++) {
    const from = f * size;
    const to = Math.min(n, from + size);
    let sum = 0;
    for (let i = from; i < to; i++) sum += (data[i] ?? 0) ** 2;
    const rms = Math.sqrt(sum / (to - from));
    level[f] = rms;
    loudest = Math.max(loudest, rms);
  }

  let last = frames - 1;
  while (last > 0 && (level[last] ?? 0) < loudest * END_FRACTION) last--;
  const end = Math.max(start + WINDOW, Math.min(n, (last + 1) * size) / rate);

  let sum = 0;
  let count = 0;
  for (let f = 0; f < frames; f++) {
    const v = level[f] ?? 0;
    if (v >= loudest * LOUD_FRACTION) {
      sum += v * v;
      count++;
    }
  }
  const rms = Math.sqrt(sum / Math.max(1, count));

  const spots: number[] = [];
  if (grainSpan > 0) {
    const across = Math.ceil((grainSpan * rate) / size);
    for (let f = 0; f < frames; f++) {
      const t = (f * size) / rate;
      if (t < start || t + grainSpan > end || (level[f] ?? 0) < rms * SPOT_FRACTION) continue;
      let steady = true;
      for (let g = f; g < Math.min(frames, f + across) && steady; g++) steady = (level[g] ?? 0) >= rms * SPOT_FLOOR;
      if (steady) spots.push(t);
    }
  }
  return { start, end, peak, rms, spots };
}

/** Fetches one file's bytes. The default uses fetch(); tests pass their own. */
export type SampleLoader = (url: string) => Promise<ArrayBuffer>;

/** Thrown where there is nothing to fetch from (Node, tests): fall back without a warning. */
export class SamplesUnavailable extends Error {}

export const fetchSample: SampleLoader = async (url) => {
  if (typeof fetch !== "function" || typeof location === "undefined") throw new SamplesUnavailable(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.arrayBuffer();
};

function defaultBaseUrl(): string {
  return `${import.meta.env?.BASE_URL ?? "/"}audio/`;
}

/** decodeAudioData, in both its promise form and the callback form older Safari needs. */
export function decode(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    try {
      const result = ctx.decodeAudioData(data, resolve, (err) => reject(err ?? new Error("decode failed")));
      if (result && typeof result.then === "function") result.then(resolve, reject);
    } catch (err) {
      reject(err);
    }
  });
}

export type SampleState = "idle" | "loading" | "ready" | "failed";

export interface SampleBank {
  /** The decoded sample, or null while it is loading or if it failed. */
  get(name: SampleName): Sample | null;
  state(name: SampleName): SampleState;
  /** Starts loading any of `names` not yet started; resolves once those have settled. Never rejects. */
  load(names: readonly SampleName[], ctx: BaseAudioContext): Promise<void>;
  /** Resolves once everything started so far has loaded or failed. Never rejects. */
  settled(): Promise<void>;
  /** Goes up by one whenever a sample becomes ready, so callers can cache what they derive. */
  readonly version: number;
}

export function createSampleBank(loader: SampleLoader = fetchSample, baseUrl?: string): SampleBank {
  const ready = new Map<SampleName, Sample>();
  const pending = new Map<SampleName, Promise<void>>();
  const failed = new Set<SampleName>();
  let version = 0;
  let warned = false;

  function fail(name: SampleName, err: unknown): void {
    failed.add(name);
    if (err instanceof SamplesUnavailable || warned) return;
    warned = true;
    console.warn("[audio] a recorded effect could not be loaded; using the synthesised one:", err);
  }

  function start(name: SampleName, ctx: BaseAudioContext): Promise<void> {
    const url = `${baseUrl ?? defaultBaseUrl()}${name}.mp3`;
    const job = Promise.resolve()
      .then(() => loader(url))
      .then((bytes) => decode(ctx, bytes))
      .then((buffer) => {
        const span = (TEAR_FILES as readonly string[]).includes(name) ? TEAR_GRAIN_SPAN : 0;
        const info = analyseSample(buffer.getChannelData(0), buffer.sampleRate, span);
        if (!info) throw new Error(`${url}: silent or too short`);
        ready.set(name, { name, buffer, ...info });
        version += 1;
      })
      .catch((err: unknown) => fail(name, err))
      .finally(() => {
        pending.delete(name);
      });
    pending.set(name, job);
    return job;
  }

  return {
    get: (name) => ready.get(name) ?? null,
    state(name) {
      if (ready.has(name)) return "ready";
      if (pending.has(name)) return "loading";
      return failed.has(name) ? "failed" : "idle";
    },
    load(names, ctx) {
      const jobs: Promise<void>[] = [];
      for (const name of names) {
        const job = pending.get(name) ?? (ready.has(name) || failed.has(name) ? null : start(name, ctx));
        if (job) jobs.push(job);
      }
      return Promise.all(jobs).then(() => undefined);
    },
    settled: () => Promise.all([...pending.values()]).then(() => undefined),
    get version() {
      return version;
    },
  };
}
