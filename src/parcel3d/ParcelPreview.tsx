import { useEffect, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import type { Wrapping } from "../../shared/gift";
import { lookOf } from "../gift/wrapping";
import { TEAR } from "../tear/tuning";
import { sampleItems, wholeTop, wrappedSides } from "./faces";
import { VIEWS } from "./pose";
import { ParcelScene } from "./scene";

interface ParcelPreviewProps {
  wrapping: Pick<Wrapping, "paper" | "ribbon">;
  to: string;
  from: string;
  /** Shown instead when the 3D table cannot be drawn. */
  fallback: ReactNode;
  className?: string;
}

/**
 * The wrapped parcel in 3D, as it will arrive: the chosen paper and ribbon
 * on the real thing, with the tag. Nothing to touch; drawn again when the
 * paper or ribbon changes.
 */
export function ParcelPreview({ wrapping, to, from, fallback, className = "" }: ParcelPreviewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [flat, setFlat] = useState(false);
  const reduced = Boolean(useReducedMotion());

  useEffect(() => {
    const container = ref.current;
    if (!container || flat) return;
    let scene: ParcelScene;
    try {
      const look = lookOf(wrapping);
      scene = new ParcelScene({
        container,
        top: wholeTop(look.paper),
        sides: wrappedSides(look.paper),
        items: sampleItems(),
        lowPower: true,
        ribbonColor: look.ribbonColor,
        tag: { to: to.trim() || "…", from: from.trim() || "…" },
        stripHalfWidth: TEAR.halfWidth,
        reducedMotion: reduced,
        callbacks: { onBowPull() {}, onTearFront() {}, onTearEnd() {}, onTearSpeed() {} },
      });
    } catch {
      setFlat(true);
      return;
    }
    scene.setCamera({ ...VIEWS.hero, radius: VIEWS.hero.radius * 1.12 });
    return () => scene.dispose();
  }, [wrapping.paper, wrapping.ribbon, to, from, reduced, flat]);

  if (flat) return <>{fallback}</>;
  return <div ref={ref} className={`parcel-preview ${className}`} role="img" aria-label="The wrapped parcel" />;
}
