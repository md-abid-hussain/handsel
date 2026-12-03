/** Geometry for a hand-drawn underline. Pure, so it runs in Node tests. */

export interface LineBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where a phrase sits in a text: the first exact match, else the first
 * match ignoring case. Null when the phrase is empty or absent.
 */
export function findPhrase(text: string, phrase: string | null | undefined): { start: number; end: number } | null {
  const wanted = phrase?.trim();
  if (!wanted) return null;
  let start = text.indexOf(wanted);
  if (start === -1) start = text.toLowerCase().indexOf(wanted.toLowerCase());
  return start === -1 ? null : { start, end: start + wanted.length };
}

/** Joins the boxes of text fragments that share a line into one box per line. */
export function mergeLines(boxes: readonly LineBox[]): LineBox[] {
  const lines: LineBox[] = [];
  for (const box of boxes) {
    if (!(box.w > 0.5)) continue;
    const mid = box.y + box.h / 2;
    const line = lines.find((l) => mid > l.y && mid < l.y + l.h);
    if (!line) {
      lines.push({ ...box });
      continue;
    }
    const right = Math.max(line.x + line.w, box.x + box.w);
    line.x = Math.min(line.x, box.x);
    line.w = right - line.x;
  }
  return lines.sort((a, b) => a.y - b.y);
}

const r = (n: number) => Math.round(n * 10) / 10;

/**
 * Two pen strokes under one line of text: out, then back a little lower, the
 * way a person underlines twice. `drop` is how far down the line box the
 * stroke sits (0 top, 1 bottom).
 */
export function underlinePaths(line: LineBox, index: number, drop = 0.84): [string, string] {
  const y = line.y + line.h * drop;
  const x0 = line.x - 3;
  const x1 = line.x + line.w + 4;
  const w = x1 - x0;
  // A different lean for each line, always the same for the same line.
  const lean = ((index * 37) % 5) * 0.35 - 0.7;
  const out = `M${r(x0)} ${r(y + lean)} C${r(x0 + w * 0.3)} ${r(y - 1.7)} ${r(x0 + w * 0.62)} ${r(y + 1.8)} ${r(x1)} ${r(y - 0.5 - lean)}`;
  const back = `M${r(x1 - 2)} ${r(y + 2.3)} C${r(x0 + w * 0.6)} ${r(y + 3.6 + lean)} ${r(x0 + w * 0.34)} ${r(y + 0.7)} ${r(x0 + 2)} ${r(y + 2.8)}`;
  return [out, back];
}
