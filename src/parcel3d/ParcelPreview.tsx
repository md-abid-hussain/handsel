import { useEffect, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import type { Wrapping } from "../../shared/gift";
import { lookOf } from "../gift/wrapping";
import { TEAR } from "../tear/tuning";
import { sampleItems, wholeTop, wrappedSides } from "./faces";
import { VIEWS } from "./pose";
import { ParcelScene, type SceneLook } from "./scene";
import { RECOVERY } from "./recovery";

interface ParcelPreviewProps {
  wrapping: Pick<Wrapping, "paper" | "ribbon">;
  to: string;
  from: string;
  /** Shown instead when the 3D table cannot be drawn. */
  fallback: ReactNode;
  className?: string;
}

function sceneLook(wrapping: Pick<Wrapping, "paper" | "ribbon">, to: string, from: string): SceneLook {
  const look = lookOf(wrapping);
  return {
    top: wholeTop(look.paper),
    sides: wrappedSides(look.paper),
    ribbonColor: look.ribbonColor,
    tag: { to: to.trim() || "…", from: from.trim() || "…" },
  };
}

/**
 * The wrapped parcel in 3D, as it will arrive: the chosen paper and ribbon
 * on the real thing, with the tag. Nothing to touch.
 *
 * One scene, and so one drawing context, for as long as the step is open: a
 * new paper, ribbon or name changes it in place. When the scene cannot be
 * made, or the browser takes its context away and does not give it back, the
 * flat parcel stands in while it tries again, a little later and on the next
 * change; it comes back to 3D as soon as it can.
 */
export function ParcelPreview({ wrapping, to, from, fallback, className = "" }: ParcelPreviewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ParcelScene | null>(null);
  /** The look the scene has now, so it is only changed when the choice changes. */
  const shown = useRef("");
  const failures = useRef(0);
  const [flat, setFlat] = useState(false);
  /** Bumped to make the scene again (after a failure, or a context that never came back). */
  const [attempt, setAttempt] = useState(0);
  const reduced = Boolean(useReducedMotion());

  const latest = useRef({ wrapping, to, from });
  latest.current = { wrapping, to, from };
  const key = JSON.stringify([wrapping.paper, wrapping.ribbon, to, from]);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
    const clear = () => {
      for (const t of timers) window.clearTimeout(t);
      timers.length = 0;
    };
    const again = () => setAttempt((n) => n + 1);

    let scene: ParcelScene;
    try {
      const { wrapping: w, to: t, from: f } = latest.current;
      const look = sceneLook(w, t, f);
      scene = new ParcelScene({
        container,
        ...look,
        items: sampleItems(),
        lowPower: true,
        stripHalfWidth: TEAR.halfWidth,
        reducedMotion: reduced,
        callbacks: {
          onBowPull() {},
          onTearFront() {},
          onTearEnd() {},
          onTearSpeed() {},
          onContextLost() {
            // A blink is not worth a swap; a context that stays away is replaced.
            later(() => setFlat(true), RECOVERY.flatAfterMs);
            later(again, RECOVERY.rebuildAfterMs);
          },
          onContextRestored() {
            clear();
            setFlat(false);
          },
        },
      });
      shown.current = JSON.stringify([w.paper, w.ribbon, t, f]);
    } catch {
      // No drawing context this time (a busy or reset graphics card): flat for now, and try again.
      setFlat(true);
      const wait = RECOVERY.retryMs[failures.current];
      failures.current++;
      if (wait !== undefined) later(again, wait);
      return clear;
    }
    failures.current = 0;
    sceneRef.current = scene;
    setFlat(false);
    scene.setCamera({ ...VIEWS.hero, radius: VIEWS.hero.radius * 1.12 });
    if (import.meta.env.DEV) (window as unknown as { __preview?: ParcelScene }).__preview = scene;
    return () => {
      clear();
      sceneRef.current = null;
      scene.dispose();
    };
  }, [attempt, reduced]);

  // A new choice: changed in place, or, with no scene to change, a reason to try making one again.
  useEffect(() => {
    if (key === shown.current) return;
    const scene = sceneRef.current;
    if (!scene) {
      failures.current = 0;
      setAttempt((n) => n + 1);
      return;
    }
    const { wrapping: w, to: t, from: f } = latest.current;
    scene.setLook(sceneLook(w, t, f));
    shown.current = key;
  }, [key]);

  return (
    <>
      <div
        ref={ref}
        className={`parcel-preview ${className}`}
        role="img"
        aria-label="The wrapped parcel"
        aria-hidden={flat || undefined}
        style={flat ? { display: "none" } : undefined}
      />
      {flat && fallback}
    </>
  );
}
