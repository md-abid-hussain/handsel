import { useId, type CSSProperties } from "react";
import "./logo.css";

/**
 * Where the logo sits. "felt": on the dark felt (cream lettering). "paper":
 * on cream or white (ink lettering). "mono": everything in the current text
 * colour, for one-colour use; the parcel's faces are told apart by strength.
 */
export type LogoTone = "felt" | "paper" | "mono";

interface MarkProps {
  /** Width and height in px. */
  size?: number;
  tone?: LogoTone;
  /** Settle the bow on first paint and tilt on hover. Off under reduced motion. */
  lively?: boolean;
  /** Set when the mark stands alone; leave out when text beside it already says Handsel. */
  title?: string;
  className?: string;
}

// The parcel's colours: cranberry paper, marigold ribbon, lit from above left.
const COLOUR = {
  top: "#d63b50",
  left: "#bb273b",
  right: "#8a1a2b",
  edge: "#ec6b7c",
  bandTop: "#f6bb45",
  bandLeft: "#e59e25",
  bandRight: "#b87518",
  loop: "#f8c453",
  loopIn: "#a3640f",
  knot: "#e8a22b",
  shine: "#fff1c9",
  tag: "#f5ebdd",
} as const;

// One ink: how strong each part is.
const MONO: Record<keyof typeof COLOUR, number> = {
  top: 0.5,
  left: 0.36,
  right: 0.24,
  edge: 0,
  bandTop: 1,
  bandLeft: 0.9,
  bandRight: 0.8,
  loop: 1,
  loopIn: 0.5,
  knot: 1,
  shine: 0,
  tag: 0,
};

/**
 * The Handsel mark: a small parcel seen from above and to one side, tied
 * with a ribbon and a bow. Drawn on a 64 unit grid; about 2 kB as markup.
 */
export function LogoMark({ size = 32, tone = "felt", lively = false, title, className }: MarkProps) {
  const titleId = useId();
  const mono = tone === "mono";
  const f = (part: keyof typeof COLOUR) =>
    mono ? { fill: "currentColor", fillOpacity: MONO[part] } : { fill: COLOUR[part] };
  // Below 24 px the fine parts (the loops' insides, the tails, the shine, the
  // shadow) only blur, so they go and the parcel fills the square. The tag,
  // with its H, waits for 48 px; smaller it is a white speck.
  const fine = size >= 24;
  const tag = size >= 48;
  return (
    <svg
      width={size}
      height={size}
      viewBox={fine ? "4 6 56 56" : "8 9.5 48 48"}
      className={`hs-mark${lively ? " hs-lively" : ""}${className ? ` ${className}` : ""}`}
      role={title ? "img" : undefined}
      aria-labelledby={title ? titleId : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title && <title id={titleId}>{title}</title>}
      {fine && <ellipse className="hs-shadow" cx="32" cy="56.5" rx="25" ry="5" fill={mono ? "currentColor" : "#000"} fillOpacity={mono ? 0.14 : tone === "paper" ? 0.16 : 0.28} />}
      <g className="hs-box">
        <path d="M32 15 55 26.5 32 38 9 26.5z" {...f("top")} />
        <path d="M9 26.5 32 38v19L9 45.5z" {...f("left")} />
        <path d="M32 38 55 26.5v19L32 57z" {...f("right")} />
        {!mono && fine && <path d="M9 26.5 32 38 55 26.5M32 38v19" fill="none" stroke={COLOUR.edge} strokeWidth=".7" strokeOpacity=".7" />}
        {/* the ribbon: two bands crossing the lid, each running down a side */}
        <path d="M22.6 19.7 45.6 31.2 41.4 33.3 18.4 21.8zM41.4 19.7 18.4 31.2 22.6 33.3 45.6 21.8z" {...f("bandTop")} />
        <path d="M18.4 31.2 22.6 33.3v19l-4.2-2.1z" {...f("bandLeft")} />
        <path d="M45.6 31.2 41.4 33.3v19l4.2-2.1z" {...f("bandRight")} />
        {/* a tag on a string, as the app's parcels carry, with an H written on it */}
        {tag && (
          <>
            <path d="M30.6 28.8c-2.2 4.2-4.4 8.2-5.7 12.9" fill="none" stroke={mono ? "currentColor" : COLOUR.tag} strokeWidth=".55" strokeOpacity=".9" />
            <path
              d="M24 37.8 31.4 41.5v7L24 44.8l-1.5-4.2z"
              {...(mono ? { fill: "none", stroke: "currentColor", strokeWidth: 0.6, strokeLinejoin: "round" as const } : f("tag"))}
            />
            <circle cx="24.9" cy="41.75" r=".6" {...f("left")} />
            <path d="M27.2 41.1q-.2 1.8 0 3.6M29.5 42.3q-.2 1.8 0 3.5M27.1 42.9l2.4 1.2" fill="none" stroke={mono ? "currentColor" : COLOUR.right} strokeWidth=".7" strokeLinecap="round" />
          </>
        )}
      </g>
      <g className="hs-bow">
        {fine && <path d="M30.6 28.4 25.4 36l2.6-.7 1.1 2.6 3.8-8.8zM33.4 28.4 38.6 36l-2.6-.7-1.1 2.6-3.8-8.8z" {...f("bandLeft")} />}
        <path d="M32 26c-6-9.6-17-15-20-10.6-2.6 3.8 5 11.4 20 10.6zM32 26c6-9.6 17-15 20-10.6 2.6 3.8-5 11.4-20 10.6z" {...f("loop")} />
        {fine && <path d="M30.2 24.7c-4.5-5.8-11.4-9.6-13.5-7.4-1.8 2 4 6.7 13.5 7.4zM33.8 24.7c4.5-5.8 11.4-9.6 13.5-7.4 1.8 2-4 6.7-13.5 7.4z" {...f("loopIn")} />}
        {!mono && fine && <path d="M13.4 15.4c3-2.6 10.6 1.4 15.6 7.6M50.6 15.4c-3-2.6-10.6 1.4-15.6 7.6" fill="none" stroke={COLOUR.shine} strokeWidth=".9" strokeLinecap="round" strokeOpacity=".75" />}
        <rect x="28.4" y="22.8" width="7.2" height="6.4" rx="2.6" {...f("knot")} />
      </g>
    </svg>
  );
}

interface LogoProps {
  /** Height of the mark in px; the lettering is sized from it. */
  size?: number;
  tone?: LogoTone;
  /**
   * Show "a little something": under the name (true or "under"), the two lines
   * as tall as the mark; or "beside" it on the same line, for a bar whose
   * height must not grow.
   */
  tagline?: boolean | "under" | "beside";
  lively?: boolean;
  className?: string;
}

/** The mark and the name, with the tagline if asked. Read as one word: "Handsel". */
export function Logo({ size = 32, tone = "felt", tagline = false, lively = false, className }: LogoProps) {
  const layout = tagline === "beside" ? " hs-tag-beside" : tagline ? " hs-has-tag" : "";
  return (
    <span
      className={`hs-logo hs-tone-${tone}${layout}${className ? ` ${className}` : ""}`}
      style={{ "--hs-size": `${size}px` } as CSSProperties}
      role="img"
      aria-label={tagline ? "Handsel: a little something" : "Handsel"}
    >
      <LogoMark size={size} tone={tone} lively={lively} />
      <span className="hs-words" aria-hidden="true">
        <span className="hs-name">Handsel</span>
        {tagline && <span className="hs-tag">a little something</span>}
      </span>
    </span>
  );
}
