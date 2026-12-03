/**
 * A hand-drawn underline under a phrase, in pen, drawn stroke by stroke.
 *
 * Why not rough-notation: it measures with viewport rectangles, so anything
 * it draws inside a scaled or tilted element (a letter held up to read) comes
 * out at the wrong size and place. This measures in the paper's own
 * coordinates instead.
 *
 * Put it inside `within` (a positioned element) and point `of` at the span
 * that holds the phrase.
 */
import { type RefObject, useEffect, useState } from "react";
import { type LineBox, mergeLines, underlinePaths } from "./underline";

export interface InkUnderlineProps {
  of: RefObject<HTMLElement | null>;
  within: RefObject<HTMLElement | null>;
  /** Draw the strokes in; false shows them already drawn. */
  draw?: boolean;
  /** Seconds to wait before the first stroke. */
  delay?: number;
  className?: string;
}

function measure(target: HTMLElement, paper: HTMLElement): LineBox[] {
  const frame = paper.getBoundingClientRect();
  // The paper may be drawn larger or smaller than it is laid out.
  const scale = paper.offsetWidth > 0 ? frame.width / paper.offsetWidth : 1;
  if (!(scale > 0)) return [];
  return mergeLines(
    Array.from(target.getClientRects(), (box) => ({
      x: (box.left - frame.left) / scale,
      y: (box.top - frame.top) / scale,
      w: box.width / scale,
      h: box.height / scale,
    })),
  );
}

const same = (a: LineBox[], b: LineBox[]) =>
  a.length === b.length &&
  a.every((line, i) => {
    const other = b[i];
    return other !== undefined && Math.abs(line.x - other.x) < 0.5 && Math.abs(line.y - other.y) < 0.5 && Math.abs(line.w - other.w) < 0.5;
  });

export function InkUnderline({ of, within, draw = true, delay = 0, className = "" }: InkUnderlineProps) {
  const [lines, setLines] = useState<LineBox[]>([]);

  // An effect, not a layout effect: `within` is usually this component's own parent, whose ref is set after ours would run.
  useEffect(() => {
    const target = of.current;
    const paper = within.current;
    if (!target || !paper) return;
    const update = () => {
      const next = measure(target, paper);
      setLines((was) => (same(was, next) ? was : next));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(paper);
    // Handwriting fonts arrive late and move the words.
    void document.fonts?.ready.then(update);
    return () => observer.disconnect();
  }, [of, within]);

  if (lines.length === 0) return null;
  const total = lines.reduce((sum, line) => sum + line.w, 0) || 1;
  let wait = delay;

  return (
    <svg className={`fx-underline ${className}`} data-draw={draw || undefined} aria-hidden="true">
      {lines.map((line, i) => {
        const [out, back] = underlinePaths(line, i);
        const seconds = 0.28 + 0.5 * (line.w / total);
        const first = wait;
        wait += seconds * 1.55;
        return (
          <g key={i}>
            <path d={out} pathLength={1} style={{ animationDuration: `${seconds}s`, animationDelay: `${first}s` }} />
            <path
              d={back}
              pathLength={1}
              className="fx-underline-back"
              style={{ animationDuration: `${seconds * 0.8}s`, animationDelay: `${first + seconds * 0.75}s` }}
            />
          </g>
        );
      })}
    </svg>
  );
}
