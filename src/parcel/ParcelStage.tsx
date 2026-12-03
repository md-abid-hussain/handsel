import type { ReactNode, RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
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
}

/**
 * Lays out the parcel, the line of guidance under it and, once it is open,
 * what came out of the box.
 */
export function ParcelStage({ stage, hint, parcel, children, contents }: ParcelStageProps) {
  const open = stage === "contents";
  const canAutoOpen = parcel && (stage === "ribbon" || stage === "paper");

  return (
    <div className={`parcel-stage flex w-full flex-1 flex-col items-center ${open ? "justify-start pt-6" : "justify-center"}`}>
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
            type="button"
            className="mt-2 text-sm text-cream/70 underline decoration-cream/40 underline-offset-4 hover:text-cream"
            onClick={() => parcel.current?.autoOpen()}
          >
            Open it for me
          </button>
        )}
      </div>

      {open && contents && (
        <motion.div
          className="flex w-full max-w-md flex-col gap-5 pb-10"
          initial="packed"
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
