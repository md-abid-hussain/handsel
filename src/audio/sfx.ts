/**
 * The paper and foley effects the app calls (PaperSfx in contract.ts), played
 * from recordings once they have loaded, and from the synthesised versions in
 * paper.ts until then, or for good if a file cannot be fetched or decoded.
 * Loading starts with the first unlock and never holds anything up; before
 * unlock, while muted and without Web Audio every call is a silent no-op.
 */
import { createBed } from "./bed";
import type { PaperSfx } from "./contract";
import { audibleEngine, currentEngine, onEngine, reportOnce } from "./engine";
import { SHOTS, type ShotName, playShot } from "./foley";
import { createTearGranulator } from "./granular";
import { createSynthPaperSfx } from "./paper";
import { CORE_SAMPLES, type Sample, type SampleLoader, TEAR_FILES, createSampleBank } from "./samples";

/** PaperSfx plus the effects that came with the recordings. */
export interface FoleySfx extends PaperSfx {
  /** Tissue paper parting inside the box. About 1 s; silent-safe to call any time. */
  tissue(): void;
  /** A soft, airy shimmer for the moment the box opens. About 1.7 s; no fallback, so silent until loaded. */
  shimmer(): void;
  /**
   * Fades a very quiet room-and-fire bed in (true) or out (false). Off by
   * default; its 105 KB file is only fetched the first time it is turned on.
   */
  ambience(on: boolean): void;
  /** Resolves once every recording asked for so far has loaded or failed. Never rejects. */
  whenLoaded(): Promise<void>;
}

export interface PaperSfxOptions {
  /** Fetches a file's bytes; defaults to fetch(). For tests. */
  loader?: SampleLoader;
  /** Where the files are served from; defaults to `${BASE_URL}audio/`. */
  baseUrl?: string;
}

/** Pops in a burst share the headroom; the crowd forgets with this time constant (s). */
const POP_CROWD_TIME = 0.15;
/** Pops in a burst are spread over this much time so they do not flam. */
const POP_SPREAD = 0.012;

export function createPaperSfx(options: PaperSfxOptions = {}): FoleySfx {
  const synth = createSynthPaperSfx();
  const bank = createSampleBank(options.loader, options.baseUrl);
  const granulator = createTearGranulator();
  const bed = createBed();
  let wantBed = false;
  let tears: Sample[] = [];
  let tearsVersion = -1;
  let crowd = 0;
  let lastPop = -Infinity;

  function guard(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      reportOnce(err);
    }
  }

  onEngine((e) => {
    void bank.load(CORE_SAMPLES, e.ctx);
    if (wantBed) syncBed();
  });

  function readyTears(): Sample[] {
    if (tearsVersion !== bank.version) {
      tearsVersion = bank.version;
      tears = TEAR_FILES.map((n) => bank.get(n)).filter((s): s is Sample => s !== null && s.spots.length > 0);
    }
    return tears;
  }

  /** Plays a recorded one-shot if it would be heard, or `fallback` while it is not loaded. */
  function shot(name: ShotName, fallback?: () => void, scale = 1, delay = 0): void {
    guard(() => {
      const e = audibleEngine();
      if (!e) return;
      const s = bank.get(name);
      if (s) playShot(e, s, SHOTS[name], scale, delay);
      else fallback?.();
    });
  }

  function syncBed(): void {
    if (!wantBed) {
      bed.stop();
      return;
    }
    // Not yet unlocked: the onEngine listener comes back here.
    const e = currentEngine();
    if (!e) return;
    const room = bank.get("room");
    if (room) bed.start(e, room);
    else if (bank.state("room") === "idle") void bank.load(["room"], e.ctx).then(() => guard(syncBed));
  }

  return {
    tear(intensity) {
      if (!Number.isFinite(intensity)) return;
      guard(() => {
        const e = audibleEngine();
        if (!e) return;
        const ready = readyTears();
        if (ready.length > 0) granulator.tear(e, intensity, ready);
        else synth.tear(intensity);
      });
    },
    rip: () => shot("rip", synth.rip),
    ribbon: () => shot("ribbon", synth.ribbon),
    lid: () => shot("lid", synth.lid),
    tissue: () => shot("tissue", synth.tissue),
    shimmer: () => shot("shimmer"),
    pop() {
      guard(() => {
        const e = audibleEngine();
        if (!e) return;
        if (!bank.get("pop")) {
          synth.pop();
          return;
        }
        const now = e.ctx.currentTime;
        const gap = now >= lastPop ? now - lastPop : Infinity;
        crowd = crowd * Math.exp(-gap / POP_CROWD_TIME) + 1;
        lastPop = now;
        shot("pop", undefined, 1 / Math.sqrt(crowd), Math.random() * POP_SPREAD);
      });
    },
    ambience(on) {
      guard(() => {
        wantBed = Boolean(on);
        syncBed();
      });
    },
    whenLoaded: () => bank.settled(),
  };
}
