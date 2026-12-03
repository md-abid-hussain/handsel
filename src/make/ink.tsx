/**
 * Things being made by hand: text that appears as if written with a pen,
 * still wet for a moment, and a music-box strip being punched note by note.
 */
import type { ReactNode } from "react";
import type { Tune } from "../../shared/gift";
import { tuneToMidi } from "../../shared/gift";
import type { Melody } from "../audio";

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

interface Hole {
  x: number;
  y: number;
}

/** Where each note's hole goes on a strip, 0 to 1 both ways. */
export function holesFor(notes: ReadonlyArray<readonly [number | null, number]>): Hole[] {
  const total = notes.reduce((sum, [, beats]) => sum + beats, 0) || 1;
  const pitches = notes.map(([midi]) => midi).filter((m): m is number => m !== null);
  const low = Math.min(...pitches);
  const high = Math.max(...pitches);
  const span = Math.max(1, high - low);
  const holes: Hole[] = [];
  let beat = 0;
  for (const [midi, beats] of notes) {
    if (midi !== null) holes.push({ x: beat / total, y: 1 - (midi - low) / span });
    beat += beats;
  }
  return holes;
}

export function notesOf(tune: Tune | null, fallback: Melody | null): ReadonlyArray<readonly [number | null, number]> {
  if (tune) return tuneToMidi(tune);
  return fallback?.notes ?? [];
}

interface PunchStripProps {
  notes: ReadonlyArray<readonly [number | null, number]>;
  /** 0 to 1: how much of the strip has been punched. */
  progress: number;
  className?: string;
}

/** A paper strip for a music box, its holes punched left to right. */
export function PunchStrip({ notes, progress, className = "" }: PunchStripProps) {
  const holes = holesFor(notes);
  const punched = Math.round(holes.length * Math.max(0, Math.min(1, progress)));
  const W = 320;
  const H = 72;
  const pad = 12;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`mk-strip ${className}`} role="img" aria-label={`A music-box strip with ${holes.length} notes`}>
      <rect x="0" y="0" width={W} height={H} rx="3" className="mk-strip-paper" />
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={i} x1="4" x2={W - 4} y1={pad + (i * (H - pad * 2)) / 4} y2={pad + (i * (H - pad * 2)) / 4} className="mk-strip-line" />
      ))}
      {holes.slice(0, punched).map((hole, i) => (
        <circle
          key={i}
          cx={pad + hole.x * (W - pad * 2)}
          cy={pad + hole.y * (H - pad * 2)}
          r="3.6"
          className="mk-strip-hole"
        />
      ))}
    </svg>
  );
}
