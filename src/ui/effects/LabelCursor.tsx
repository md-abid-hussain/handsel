/**
 * A small paper label that travels beside the cursor while it is over the
 * element this is placed in, saying what a press will do ("Pull", "Tear").
 * Mouse and trackpad only: nothing is rendered for touch, and the real
 * cursor is left alone.
 *
 * Adapted from Magic UI's Pointer (MIT); see CREDITS.md.
 *
 *   <div className="relative">
 *     <LabelCursor label={stage === "ribbon" ? "Pull" : "Tear"} />
 *     ...
 *   </div>
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { useFinePointer } from "./pointer";

export interface LabelCursorProps {
  /** What the label says. Null or empty hides it. */
  label: string | null | undefined;
  /** Where the label sits from the cursor's tip, in px. */
  offsetX?: number;
  offsetY?: number;
}

const FOLLOW = { stiffness: 520, damping: 38, mass: 0.5 } as const;

export function LabelCursor({ label, offsetX = 16, offsetY = 18 }: LabelCursorProps) {
  const fine = useFinePointer();
  const reduce = useReducedMotion();
  const anchor = useRef<HTMLSpanElement>(null);
  const [over, setOver] = useState(false);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, FOLLOW);
  const sy = useSpring(y, FOLLOW);

  useEffect(() => {
    const area = anchor.current?.parentElement;
    if (!fine || !area) return;
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      x.set(event.clientX + offsetX);
      y.set(event.clientY + offsetY);
    };
    const enter = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      // Start where the cursor is, so the label does not fly in from its last place.
      x.jump(event.clientX + offsetX);
      y.jump(event.clientY + offsetY);
      sx.jump(event.clientX + offsetX);
      sy.jump(event.clientY + offsetY);
      setOver(true);
    };
    const leave = () => setOver(false);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerenter", enter);
    area.addEventListener("pointerleave", leave);
    area.addEventListener("pointercancel", leave);
    return () => {
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerenter", enter);
      area.removeEventListener("pointerleave", leave);
      area.removeEventListener("pointercancel", leave);
      setOver(false);
    };
  }, [fine, offsetX, offsetY, x, y, sx, sy]);

  const shown = fine && over && Boolean(label);

  return (
    <>
      <span ref={anchor} hidden />
      {fine &&
        createPortal(
          <AnimatePresence>
            {shown && (
              <motion.span
                key="label"
                className="fx-label-cursor"
                aria-hidden="true"
                style={{ x: reduce ? x : sx, y: reduce ? y : sy }}
                initial={{ opacity: 0, scale: 0.7, rotate: -8 }}
                animate={{ opacity: 1, scale: 1, rotate: -3 }}
                exit={{ opacity: 0, scale: 0.7, transition: { duration: 0.12 } }}
                transition={{ type: "spring", stiffness: 420, damping: 24 }}
              >
                {label}
              </motion.span>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
