/**
 * Sound for Handsel: a music box cranked by tearing paper (synthesised with
 * Web Audio) whose ready-made tunes play from recordings when its lid lifts,
 * plus paper and foley effects played from short recordings, all made with
 * ElevenLabs for this project (public/audio, see CREDITS.md). Whatever has
 * not loaded is synthesised instead. See contract.ts.
 */
export type { Melody, MusicBox, PaperSfx } from "./contract";
export type { FoleySfx, PaperSfxOptions } from "./sfx";
export { createMusicBox } from "./musicBox";
export type { MusicBoxOptions } from "./musicBox";
export { createPaperSfx } from "./sfx";
export { MELODIES } from "./melodies";
export { setMuted, unlockAudio } from "./engine";
