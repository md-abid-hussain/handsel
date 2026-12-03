import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ParcelScene } from "../parcel3d/scene";
import { TAP_AREA } from "../ui/Shell";
import type { ParcelHandle, Stage } from "./Parcel";

interface ParcelStageProps {
  stage: Stage;
  /** One line under the parcel telling the person what to do or what is happening. */
  hint: string;
  /** When set, offers a no-drag way to open the parcel. */
  parcel?: RefObject<ParcelHandle | null>;
  children: ReactNode;
  /** What was inside; shown once the box is open. */
  contents?: ReactNode;
  /**
   * The 3D scene, when there is one: then the stage keeps its size, the
   * contents are laid just under the open box, and each thing that rose out
   * of the box becomes the real object on the page, flying from where it
   * was drawn to where it lies (the object at index i of the table takes
   * the place of the item at index i in the box).
   */
  scene?: RefObject<ParcelScene | null>;
}

/**
 * Lays out the parcel, the line of guidance under it and, once it is open,
 * what came out of the box.
 */
export function ParcelStage({ stage, hint, parcel, children, contents, scene }: ParcelStageProps) {
  const open = stage === "contents";
  const canAutoOpen = parcel && (stage === "ribbon" || stage === "paper");
  const contentsRef = useRef<HTMLDivElement>(null);
  const autoOpenRef = useRef<HTMLButtonElement>(null);

  // Pulling the ribbon from the keyboard removes the button that did it; give
  // focus the next thing to do instead of dropping it on the page.
  useEffect(() => {
    if (stage !== "paper") return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    autoOpenRef.current?.focus({ preventScroll: true });
  }, [stage]);
  const reduce = useReducedMotion() ?? false;
  // Decided once, when the box opens: a 3D scene to hand over from, or not.
  const handing = useRef<boolean | null>(null);
  if (!open) handing.current = null;
  else if (handing.current === null) handing.current = Boolean(scene?.current);

  useLayoutEffect(() => {
    const live = scene?.current;
    const box = contentsRef.current;
    if (!open || !handing.current || !live || !box) return;
    // Up under the box: the first things lie just beneath it, not a screen below.
    // The camera steps back to the table view as the things come out; lay out for where the box will be.
    const from = live.itemRects();
    const rising = from.some(Boolean);
    void live.setView("table", !rising || reduce);
    const place = () => {
      const bottom = live.boxBottom("table");
      const top = box.getBoundingClientRect().top - (parseFloat(box.style.marginTop) || 0);
      box.style.marginTop = `${Math.min(0, Math.round(bottom + 6 - top))}px`;
    };
    place();
    // Each thing flies from where it was drawn in the box to its place.
    const slots = Array.from(box.querySelectorAll<HTMLElement>(".gobj-slot"));
    slots.forEach((slot, i) => {
      const r = from[i];
      if (!r || reduce) return;
      const s = slot.getBoundingClientRect();
      if (s.width === 0) return;
      const dx = r.left + r.width / 2 - (s.left + s.width / 2);
      const dy = r.top + r.height / 2 - (s.top + s.height / 2);
      const scale = Math.max(0.15, Math.min(1.5, r.width / s.width));
      slot.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 1 },
          { transform: "translate(0, 0) scale(1)", opacity: 1 },
        ],
        { duration: 820, delay: i * 70, easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: "backwards" },
      );
    });
    // In the same frame the 3D things go: there is never a moment with neither.
    live.setPose({ handoff: 1 });
    // Place again once the canvas has its final size, and whenever the window changes size.
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(place)));
    const later = window.setTimeout(place, 1200);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(later);
      window.removeEventListener("resize", place);
    };
  }, [open, scene, reduce]);

  const handover = open && handing.current === true;

  return (
    <div
      className={`parcel-stage flex w-full flex-1 flex-col items-center ${
        scene ? "justify-start pt-2" : open ? "justify-start pt-6" : "justify-center"
      }`}
      data-handover={scene ? "" : undefined}
    >
      <motion.div layout transition={{ duration: 0.7, ease: [0.3, 0, 0.2, 1] }}>
        {children}
      </motion.div>

      <div className="mt-7 min-h-[4.5rem] text-center" aria-live="polite">
        <AnimatePresence mode="wait">
          {!open && hint && (
            <motion.p
              key={hint}
              className="font-display text-2xl leading-tight text-cream"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25 }}
            >
              {hint}
            </motion.p>
          )}
        </AnimatePresence>
        {canAutoOpen && (
          <button
            ref={autoOpenRef}
            type="button"
            className={`${TAP_AREA} mt-2 text-sm text-cream/70 underline decoration-cream/40 underline-offset-4 hover:text-cream`}
            onClick={() => parcel.current?.autoOpen()}
          >
            Open it for me
          </button>
        )}
      </div>

      {open && contents && (
        <motion.div
          ref={contentsRef}
          className="parcel-contents relative z-[1] flex w-full max-w-[var(--page-read)] flex-col gap-5 pb-10"
          // Handed over from the 3D box, the things are already out: no second rise.
          initial={handover ? false : "packed"}
          animate="out"
          variants={{ out: { transition: { staggerChildren: 0.16, delayChildren: 0.25 } } }}
        >
          {contents}
        </motion.div>
      )}
    </div>
  );
}

/** Wraps one thing that comes out of the box, so it rises into place in turn. */
export function Unpacked({ children, tilt = 0 }: { children: ReactNode; tilt?: number }) {
  return (
    <motion.div
      variants={{
        packed: { opacity: 0, y: -70, scale: 0.8, rotate: tilt - 4 },
        out: { opacity: 1, y: 0, scale: 1, rotate: tilt, transition: { type: "spring", stiffness: 230, damping: 21 } },
      }}
    >
      {children}
    </motion.div>
  );
}
