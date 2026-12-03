import type { CSSProperties } from "react";
import { motion } from "motion/react";

export interface TagText {
  to: string;
  from: string;
}

interface RibbonProps {
  color: string;
  tag: TagText;
  interactive: boolean;
  /** True when catching up to a room's state: leave without animating. */
  instant: boolean;
  onPull(): void;
}

const PULL_DISTANCE = 34;

/**
 * The ribbon cross, bow and gift tag. Pulling the bow (drag or tap, or
 * Enter/Space) unties it; the bands then slide off along their own length.
 */
export function Ribbon({ color, tag, interactive, instant, onPull }: RibbonProps) {
  const slide = { duration: instant ? 0 : 0.62, ease: [0.5, 0, 0.75, 0.3] as const };
  const dark = `color-mix(in oklab, ${color} 68%, black)`;
  const light = `color-mix(in oklab, ${color} 84%, white)`;

  return (
    <motion.div
      className="parcel-layer ribbon"
      style={{ "--ribbon": color } as CSSProperties}
      initial={false}
      exit="gone"
      variants={{ gone: { opacity: [1, 1, 0], transition: { duration: instant ? 0 : 0.7, times: [0, 0.85, 1] } } }}
    >
      <motion.div className="ribbon-band ribbon-v" variants={{ gone: { y: "112%", transition: slide } }} />
      <motion.div className="ribbon-band ribbon-h" variants={{ gone: { x: "112%", transition: slide } }} />

      <motion.div
        className="tag"
        variants={{ gone: { x: "160%", y: "60%", rotate: 38, transition: { ...slide, duration: instant ? 0 : 0.7 } } }}
      >
        <span className="block">for {tag.to}</span>
        <span className="block opacity-75">from {tag.from}</span>
      </motion.div>

      <motion.button
        type="button"
        className="bow"
        aria-label="Pull the ribbon to untie it"
        disabled={!interactive}
        tabIndex={interactive ? 0 : -1}
        drag={interactive}
        dragSnapToOrigin
        dragElastic={0.3}
        dragConstraints={{ top: 0, left: 0, right: 0, bottom: 0 }}
        whileTap={interactive ? { scale: 0.96 } : undefined}
        onDragEnd={(_, info) => {
          if (Math.hypot(info.offset.x, info.offset.y) > PULL_DISTANCE) onPull();
        }}
        onClick={() => {
          if (interactive) onPull();
        }}
        variants={{
          gone: {
            scaleX: 0.15,
            scaleY: 0.5,
            y: "-40%",
            opacity: 0,
            transition: { duration: instant ? 0 : 0.34, ease: "easeIn" },
          },
        }}
        style={{ cursor: interactive ? "grab" : "default" }}
      >
        <svg viewBox="0 0 220 130" aria-hidden="true">
          {/* tails */}
          <path d="M104 62 L66 124 L88 112 L98 128 L114 66 Z" fill={dark} />
          <path d="M116 62 L154 124 L132 112 L122 128 L106 66 Z" fill={color} />
          {/* loops */}
          <path d="M110 62 C84 14 22 4 14 44 C8 80 70 96 110 62 Z" fill={color} />
          <path d="M110 62 C136 14 198 4 206 44 C212 80 150 96 110 62 Z" fill={color} />
          <path d="M110 62 C88 36 46 26 34 46 C28 62 66 74 110 62 Z" fill={dark} />
          <path d="M110 62 C132 36 174 26 186 46 C192 62 154 74 110 62 Z" fill={dark} />
          {/* sheen */}
          <path d="M30 34 C46 18 74 20 92 38" fill="none" stroke={light} strokeWidth="5" strokeLinecap="round" opacity="0.7" />
          <path d="M190 34 C174 18 146 20 128 38" fill="none" stroke={light} strokeWidth="5" strokeLinecap="round" opacity="0.7" />
          {/* knot */}
          <rect x="94" y="46" width="32" height="32" rx="9" fill={color} />
          <rect x="94" y="46" width="32" height="32" rx="9" fill="none" stroke={dark} strokeWidth="3" />
        </svg>
      </motion.button>
    </motion.div>
  );
}
