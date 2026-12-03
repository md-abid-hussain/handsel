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

/** Milliseconds between one line appearing and the next: unhurried, but a long letter is never a long wait. */
export function lineStep(lines: number): number {
  if (lines <= 1) return 0;
  return Math.round(Math.max(45, Math.min(120, 2600 / lines)));
}

/** How long each line takes to appear, ms. */
export const LINE_FADE_MS = 520;

export function readKey(objectId: string): string {
  return `tear-here:read:${objectId}`;
}
