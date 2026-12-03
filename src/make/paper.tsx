/**
 * Wrapping paper on small canvases, and a wrapped parcel to preview the
 * paper, ribbon and tag together.
 */
import { useEffect, useRef, type CSSProperties } from "react";
import { RIBBONS, type PaperId, type RibbonId, type Wrapping } from "../../shared/gift";
import { PAPERS, drawPaper } from "../tear";
import type { PaperStyle } from "../tear/contract";

export function paperStyle(id: PaperId): PaperStyle {
  const style = PAPERS.find((p) => p.id === id) ?? PAPERS[0];
  if (!style) throw new Error("No wrapping papers are defined");
  return style;
}

export function paperName(id: PaperId): string {
  return PAPERS.find((p) => p.id === id)?.name ?? id;
}

export const RIBBON_NAME: Record<RibbonId, string> = {
  cranberry: "Cranberry",
  marigold: "Marigold",
  navy: "Navy",
  cream: "Cream",
  blush: "Blush",
};

/** A canvas printed with one of the wrapping papers, at whatever size CSS gives it. */
export function PaperCanvas({ paper, className, style }: { paper: PaperId; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let drawn = "";
    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!(width > 0 && height > 0)) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const key = `${paper}|${Math.round(width * dpr)}x${Math.round(height * dpr)}`;
      if (key === drawn) return;
      drawn = key;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      try {
        drawPaper(ctx, width, height, paperStyle(paper));
      } catch {
        ctx.fillStyle = paperStyle(paper).base;
        ctx.fillRect(0, 0, width, height);
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [paper]);

  return <canvas ref={ref} className={className} style={style} aria-hidden="true" />;
}

/** The bow, drawn flat in the ribbon's colour. */
export function Bow({ color, className }: { color: string; className?: string }) {
  const dark = `color-mix(in oklab, ${color} 66%, black)`;
  const light = `color-mix(in oklab, ${color} 80%, white)`;
  return (
    <svg viewBox="0 0 120 72" className={className} aria-hidden="true">
      <path d="M57 38 L36 70 L46 64 L52 72 L62 40 Z" fill={dark} />
      <path d="M63 38 L84 70 L74 64 L68 72 L58 40 Z" fill={color} />
      <path d="M60 36 C44 6 10 4 12 26 C14 44 42 44 60 36 Z" fill={color} />
      <path d="M60 36 C76 6 110 4 108 26 C106 44 78 44 60 36 Z" fill={color} />
      <path d="M60 36 C48 18 26 14 24 26 C30 22 46 26 60 36 Z" fill={dark} opacity="0.55" />
      <path d="M60 36 C72 18 94 14 96 26 C90 22 74 26 60 36 Z" fill={dark} opacity="0.55" />
      <path d="M30 18 C38 14 48 20 52 26" stroke={light} strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.7" />
      <rect x="51" y="27" width="18" height="18" rx="5" fill={color} />
      <rect x="51" y="27" width="18" height="18" rx="5" fill="none" stroke={dark} strokeWidth="2" opacity="0.6" />
    </svg>
  );
}

interface MiniParcelProps {
  wrapping: Pick<Wrapping, "paper" | "ribbon">;
  to?: string;
  from?: string;
  /** CSS width of the parcel. */
  width: string;
  className?: string;
}

/** The wrapped parcel as the recipient will first see it. */
export function MiniParcel({ wrapping, to, from, width, className = "" }: MiniParcelProps) {
  const color = RIBBONS[wrapping.ribbon];
  return (
    <div className={`mk-parcel ${className}`} style={{ "--parcel-w": width, "--ribbon": color } as CSSProperties}>
      <div className="mk-parcel-shadow" />
      <PaperCanvas paper={wrapping.paper} className="mk-parcel-paper" />
      <div className="ribbon-band ribbon-v" />
      <div className="ribbon-band ribbon-h" />
      <Bow color={color} className="mk-parcel-bow" />
      {to !== undefined && (
        <div className="tag" aria-hidden="true">
          <span className="block truncate">for {to.trim() || "…"}</span>
          <span className="block truncate opacity-75">from {from?.trim() || "…"}</span>
        </div>
      )}
    </div>
  );
}
