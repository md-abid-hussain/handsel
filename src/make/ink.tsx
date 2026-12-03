/**
 * Things being made by hand: text that appears as if written with a pen,
 * still wet for a moment.
 */
import type { ReactNode } from "react";

/** How many of the newest characters are still drying. */
const WET = 22;

interface InkedProps {
  text: string;
  /** How many characters of `text` have been written. */
  shown: number;
  /** Show the pen at the end of what is written. */
  pen?: boolean;
}

export function Inked({ text, shown, pen = false }: InkedProps) {
  const end = Math.max(0, Math.min(text.length, Math.floor(shown)));
  const dryEnd = Math.max(0, end - WET);
  const wet: ReactNode[] = [];
  for (let i = dryEnd; i < end; i++) {
    wet.push(
      <span key={i} className="mk-wet">
        {text[i]}
      </span>,
    );
  }
  return (
    <>
      {text.slice(0, dryEnd)}
      {wet}
      {pen && <span className="mk-pen" aria-hidden="true" />}
    </>
  );
}
