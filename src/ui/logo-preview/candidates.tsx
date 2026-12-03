/**
 * Three ideas for the Handsel mark, drawn for the preview page only. The one
 * chosen lives in ../Logo.tsx; these never ship in the app's bundle.
 */
import type { ReactNode } from "react";

export type Tone = "colour" | "mono";

interface Props {
  size: number;
  tone?: Tone;
}

function Svg({ size, children, label }: { size: number; children: ReactNode; label: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={label}>
      {children}
    </svg>
  );
}

/** Fill for a part: its colour, or the one ink at a given strength. */
const paint = (tone: Tone, colour: string, ink: number) =>
  tone === "mono" ? { fill: "currentColor", fillOpacity: ink } : { fill: colour };

/* ------------------------------------------------------------------ */
/* B. Front three-quarter parcel; the ribbon on its face makes an H.   */
/* ------------------------------------------------------------------ */
export function MarkH({ size, tone = "colour" }: Props) {
  const p = (c: string, i: number) => paint(tone, c, i);
  return (
    <Svg size={size} label="Handsel (idea B)">
      <ellipse cx="34" cy="57.5" rx="25" ry="4" {...p("#000", 0.3)} fillOpacity={tone === "mono" ? 0.18 : 0.3} />
      {/* faces */}
      <path d="M9 25h34l12-8H21z" {...p("#d84257", 0.55)} />
      <path d="M43 25l12-8v32l-12 8z" {...p("#8c1a2c", 0.38)} />
      <path d="M9 25h34v32H9z" {...p("#c22b40", 0.72)} />
      {/* H: two straps over the lid and down the front, joined by a band */}
      <path d="M14 25h5l12-8h-5zM33 25h5l12-8h-5z" {...p("#f6c25a", 1)} />
      <path d="M14 25h5v32h-5zM33 25h5v32h-5z" {...p("#eba52e", 1)} />
      <path d="M19 38.5h14v5H19z" {...p("#eba52e", 1)} />
      {/* bow on the lid, between the straps */}
      <path d="M32 20c-4-6-11-9-13-6s4 7 13 6z" {...p("#f5bb48", 1)} />
      <path d="M32 20c4-6 11-9 13-6s-4 7-13 6z" {...p("#f5bb48", 1)} />
      <path d="M30.6 19.2c-3-3.4-7.2-5-8.2-3.6s2.6 3.6 8.2 3.6zM33.4 19.2c3-3.4 7.2-5 8.2-3.6s-2.6 3.6-8.2 3.6z" {...p("#a86a12", 0.45)} />
      <rect x="29" y="17.2" width="6" height="5" rx="2" {...p("#e39d27", 1)} />
    </Svg>
  );
}

/* ------------------------------------------------------------------ */
/* C. A corner of the paper torn back: something gold underneath.     */
/* ------------------------------------------------------------------ */
export function MarkTorn({ size, tone = "colour" }: Props) {
  const p = (c: string, i: number) => paint(tone, c, i);
  return (
    <Svg size={size} label="Handsel (idea C)">
      <ellipse cx="34" cy="57.5" rx="25" ry="4" {...p("#000", 0.3)} fillOpacity={tone === "mono" ? 0.18 : 0.3} />
      <path d="M9 25h34l12-8H21z" {...p("#d84257", 0.55)} />
      <path d="M43 25l12-8v32l-12 8z" {...p("#8c1a2c", 0.38)} />
      {/* the gold inside, showing where the paper is gone */}
      <path d="M43 36v21H22z" {...p("#ffd36b", 1)} />
      {/* front paper, its corner torn away along a ragged edge */}
      <path d="M9 25h34v11l-2.5 2.2 1 2-3 1.6.6 2.4-3.2 1.2.3 2.6-3.4.8-.2 2.7-3.3.4-.6 2.6-3 .4L22 57H9z" {...p("#c22b40", 0.72)} />
      {/* ribbon */}
      <path d="M23.5 25h5l12-8h-5z" {...p("#f6c25a", 1)} />
      <path d="M23.5 25h5v15.5l-5 4.7z" {...p("#eba52e", 1)} />
      <path d="M9 36h28.2l-4.4 5H9z" {...p("#eba52e", 1)} />
      <path d="M43 36l12-8v5l-12 8z" {...p("#c27f17", 1)} />
      {/* the flap, curled back, showing the paper's pale underside */}
      <path d="M43 36l-2.5 2.2 1 2-3 1.6.6 2.4-3.2 1.2.3 2.6-3.4.8-.2 2.7-3.3.4-.6 2.6-3 .4L22 57c6-3 13-6 17.5-10.5S44 39 43 36z" {...p("#f5ebdd", 0.3)} />
      <path d="M22 57c6-3 13-6 17.5-10.5S44 39 43 36c-1 6-4 10-8 13.5S26 55 22 57z" {...p("#d9c7ad", 0.5)} />
      {/* sparkle */}
      <path d="M50 40l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" {...p("#fff3c4", 1)} />
    </Svg>
  );
}
