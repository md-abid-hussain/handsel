/**
 * Contract for sound. `src/audio/index.ts` must export:
 *
 *   createMusicBox(): MusicBox
 *   createPaperSfx(): PaperSfx
 *   MELODIES: readonly Melody[]
 *   unlockAudio(): Promise<void>   // call inside a user gesture
 *   setMuted(muted: boolean): void
 *
 * The music box and the stand-in effects are synthesised with the Web Audio
 * API. The ready-made tunes and the paper effects also have recordings made
 * for this project with ElevenLabs (public/audio, see CREDITS.md), fetched
 * only when they will be heard; whatever has not loaded is synthesised. No
 * third-party music: every melody is original to this project.
 */

export interface Melody {
  id: string;
  name: string;
  /** Tempo used by playThrough(). */
  bpm: number;
  /** [midi note or null for a rest, length in beats]. */
  notes: ReadonlyArray<readonly [number | null, number]>;
}

export interface MusicBox {
  setMelody(melody: Melody): void;
  /**
   * Starts fetching the current melody's recording, if it has one, so that
   * it is ready when playThrough() is called. Call it when the tune is about
   * to be wanted (the parcel's ribbon is pulled); before any tap it waits for
   * the first one. Cheap to call again; nothing for a written tune.
   */
  prepare(): void;
  /**
   * The paper is the crank. Advances the melody by a tear distance in
   * normalised paper units; notes sound as their positions are crossed, so
   * tearing fast plays fast and stopping stops the tune.
   */
  crank(distance: number): void;
  /**
   * Plays the whole tune from the start: its recording if that has arrived
   * (or, if nobody had asked for it yet, arrives within a moment), otherwise
   * the melody on the music box.
   */
  playThrough(): Promise<void>;
  /** 0 to 1: how far through the melody the crank has turned. */
  readonly position: number;
  rewind(): void;
  stop(): void;
}

export interface PaperSfx {
  /** Call per tear segment; intensity 0 to 1 from tear speed. */
  tear(intensity: number): void;
  /** The last of the paper coming away. */
  rip(): void;
  /** Ribbon sliding loose. */
  ribbon(): void;
  /** Box lid lifting. */
  lid(): void;
  /** One confetti pop. */
  pop(): void;
}
