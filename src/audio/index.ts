/**
 * Sound for Tear Here: a music box cranked by tearing paper (synthesised with
 * Web Audio), plus paper and foley effects played from short recordings made
 * with ElevenLabs for this project (public/audio, see CREDITS.md), with the
 * synthesised effects standing in until those have loaded. See contract.ts.
 */
export type { Melody, MusicBox, PaperSfx } from "./contract";
export type { FoleySfx, PaperSfxOptions } from "./sfx";
export { createMusicBox } from "./musicBox";
export { createPaperSfx } from "./sfx";
export { MELODIES } from "./melodies";
export { setMuted, unlockAudio } from "./engine";
