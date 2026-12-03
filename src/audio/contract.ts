/**
 * Contract for sound. `src/audio/index.ts` must export:
 *
 *   createMusicBox(): MusicBox
 *   createPaperSfx(): PaperSfx
 *   MELODIES: readonly Melody[]
 *   unlockAudio(): Promise<void>   // call inside a user gesture
 *   setMuted(muted: boolean): void
 *
 * Everything is synthesised with the Web Audio API. No audio files, no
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
   * The paper is the crank. Advances the melody by a tear distance in
   * normalised paper units; notes sound as their positions are crossed, so
   * tearing fast plays fast and stopping stops the tune.
   */
  crank(distance: number): void;
  /** Plays the whole melody in time, from the start. */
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
