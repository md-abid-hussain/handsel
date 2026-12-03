/**
 * Recorded tunes: one small MP3 per ready-made melody (public/audio/tune-*.mp3,
 * generated with ElevenLabs music for this project; see public/audio/CREDITS.md).
 *
 * They are fetched one at a time and only when asked for, so nobody downloads
 * a tune they will not hear. Until a recording has arrived, or if it never
 * does, the music box plays the melody itself (musicBox.ts), so a missing
 * file costs nothing but the recording.
 *
 * Nothing here touches the network, `window` or an AudioContext at import.
 */
import type { Melody } from "./contract";
import { MELODIES } from "./melodies";
import { type SampleLoader, SamplesUnavailable, analyseSample, decode, fetchSample } from "./samples";

/** The melodies that have a recording, by id. "written" tunes never do. */
export const RECORDED_TUNES: readonly string[] = Object.freeze(MELODIES.map((m) => m.id));

/** Served path of a tune's recording, under the audio folder. */
export function tuneFile(id: string): string {
  return `tune-${id}.mp3`;
}

/**
 * The id of the recording for `melody`: one of our ready-made tunes, as it
 * is (also a copy that has travelled through JSON in a saved gift). Null for
 * a written or edited melody, which only the music box can play.
 */
export function recordingFor(melody: Melody | null): string | null {
  if (!melody || !RECORDED_TUNES.includes(melody.id)) return null;
  const ours = MELODIES.find((m) => m.id === melody.id);
  if (!ours) return null;
  if (ours === melody) return ours.id;
  const same =
    ours.notes.length === melody.notes.length &&
    ours.notes.every((n, i) => n[0] === melody.notes[i]?.[0] && n[1] === melody.notes[i]?.[1]);
  return same ? ours.id : null;
}

export interface Recording {
  readonly id: string;
  readonly buffer: AudioBuffer;
  /** Seconds into the buffer where the music begins (past any encoder delay). */
  readonly start: number;
}

export type RecordingState = "idle" | "loading" | "ready" | "failed";

export interface TuneRecordings {
  get(id: string): Recording | null;
  state(id: string): RecordingState;
  /**
   * Starts fetching and decoding `id` if it has not been asked for yet.
   * Resolves once it has settled; never rejects. Unknown ids and places with
   * nothing to fetch from (Node, tests) fail at once, without a request.
   */
  load(id: string, ctx: BaseAudioContext): Promise<void>;
  /** Every URL requested so far, in order: what the network has been asked for. */
  readonly requested: readonly string[];
}

function canFetch(): boolean {
  return typeof fetch === "function" && typeof location !== "undefined";
}

export interface TuneRecordingsOptions {
  /** Fetches one file's bytes. Default: fetch(), where there is one. */
  loader?: SampleLoader;
  /** Folder the files are served from. Default: the app's audio folder. */
  baseUrl?: string;
}

export function createTuneRecordings(options: TuneRecordingsOptions = {}): TuneRecordings {
  const loader = options.loader;
  const ready = new Map<string, Recording>();
  const pending = new Map<string, Promise<void>>();
  const failed = new Set<string>();
  const requested: string[] = [];
  let warned = false;

  function fail(id: string, err: unknown): void {
    failed.add(id);
    if (err instanceof SamplesUnavailable || warned) return;
    warned = true;
    // Not an error for the visitor: the music box plays the tune instead.
    console.warn("[audio] a recorded tune could not be loaded; the music box plays it instead:", err);
  }

  function start(id: string, ctx: BaseAudioContext): Promise<void> {
    const base = options.baseUrl ?? `${import.meta.env?.BASE_URL ?? "/"}audio/`;
    const url = `${base}${tuneFile(id)}`;
    requested.push(url);
    const job = Promise.resolve()
      .then(() => (loader ?? fetchSample)(url))
      .then((bytes) => decode(ctx, bytes))
      .then((buffer) => {
        const info = analyseSample(buffer.getChannelData(0), buffer.sampleRate);
        if (!info) throw new Error(`${url}: silent or too short`);
        ready.set(id, { id, buffer, start: info.start });
      })
      .catch((err: unknown) => fail(id, err))
      .finally(() => {
        pending.delete(id);
      });
    pending.set(id, job);
    return job;
  }

  return {
    get: (id) => ready.get(id) ?? null,
    state(id) {
      if (ready.has(id)) return "ready";
      if (pending.has(id)) return "loading";
      return failed.has(id) ? "failed" : "idle";
    },
    load(id, ctx) {
      const job = pending.get(id);
      if (job) return job;
      if (ready.has(id) || failed.has(id)) return Promise.resolve();
      if (!RECORDED_TUNES.includes(id) || (!loader && !canFetch())) {
        failed.add(id);
        return Promise.resolve();
      }
      return start(id, ctx);
    },
    requested,
  };
}
