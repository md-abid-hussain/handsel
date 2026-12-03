/** How a letter's words appear the first time it is unfolded. Pure. */

export interface Token {
  text: string;
  /** False for the spaces and line breaks between words. */
  word: boolean;
}

/** Splits text into words and the whitespace between them, losing nothing. */
export function splitWords(text: string): Token[] {
  return text
    .split(/(\s+)/)
    .filter((part) => part.length > 0)
    .map((part) => ({ text: part, word: !/^\s+$/.test(part) }));
}

/**
 * Which line each word is on, given how far down the page each word sits.
 * Words within a few px of each other share a line.
 */
export function lineIndexes(tops: readonly number[], tolerance = 4): number[] {
  const out: number[] = [];
  let line = -1;
  let last = Number.NEGATIVE_INFINITY;
  for (const top of tops) {
    if (Math.abs(top - last) > tolerance) {
      line += 1;
      last = top;
    }
    out.push(Math.max(0, line));
  }
  return out;
}

/** How long each line takes to appear, ms. */
export const LINE_FADE_MS = 420;

/**
 * Milliseconds between one line appearing and the next: brisk for a short
 * note, quicker for a long letter, so the whole of any letter is down within
 * about a second and a half and nobody waits to read it.
 */
export function lineStep(lines: number): number {
  if (lines <= 1) return 0;
  return Math.round(Math.max(28, Math.min(110, 1150 / (lines - 1))));
}

/** How long a letter of `lines` lines takes to be written out, ms. */
export function writingTime(lines: number): number {
  return Math.max(0, lines - 1) * lineStep(lines) + (lines > 0 ? LINE_FADE_MS : 0);
}

export function readKey(objectId: string): string {
  return `tear-here:read:${objectId}`;
}
