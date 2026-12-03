import { useEffect, useId, useRef, useState } from "react";
import { type PanInfo, motion, useReducedMotion } from "motion/react";
import { GIFT_API, type PhotosObject } from "../../../shared/gift";
import { initialOrder, nextOrder, photoAlt, previousOrder, printPose } from "./logic/photos";
import type { ObjectProps } from "./types";

/** How long a print takes to slide out from the stack before it changes place. */
const SLIDE_MS = 190;
/** A flick at least this far (CSS px) sends the top print to the back. */
const FLICK = 56;

type Shuffle = { index: number; way: "out" | "in" } | null;

/**
 * Prints of moments shared: a small fanned stack, each with a white border
 * and a line written under the picture. Flip through with the buttons, a tap
 * on the top print, or a flick sideways.
 */
export function Photos({ object, preview, held }: ObjectProps<PhotosObject>) {
  // Lying on the table the stack is only looked at; it can be flipped through once picked up.
  const live = !preview && held !== false;
  const titleId = useId();
  const reduce = useReducedMotion() ?? false;
  const count = object.photos.length;
  const [order, setOrder] = useState(() => initialOrder(count));
  const [shuffle, setShuffle] = useState<Shuffle>(null);
  const timer = useRef<number | undefined>(undefined);
  const title = object.title.trim();
  const front = order[0] ?? 0;

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function go(way: "next" | "previous") {
    if (count < 2 || shuffle) return;
    if (reduce) {
      setOrder(way === "next" ? nextOrder : previousOrder);
      return;
    }
    // The top print slides out and is tucked under; or the bottom one slides out and is laid on top.
    const index = way === "next" ? front : (order[order.length - 1] ?? front);
    setShuffle({ index, way: way === "next" ? "out" : "in" });
    timer.current = window.setTimeout(() => {
      setOrder(way === "next" ? nextOrder : previousOrder);
      setShuffle(null);
    }, SLIDE_MS);
  }

  function onFlick(_: unknown, info: PanInfo) {
    if (Math.abs(info.offset.x) >= FLICK) go(info.offset.x > 0 ? "next" : "previous");
  }

  return (
    <article
      className="gobj-photos"
      data-preview={preview || undefined}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : count === 1 ? "A photograph" : `${count} photographs`}
    >
      {title && (
        <p id={titleId} className="gobj-photos-label font-hand">
          {title}
        </p>
      )}
      <div className="gobj-photos-stack">
        {object.photos.map((photo, i) => {
          const depth = Math.max(0, order.indexOf(i));
          const pose = printPose(i, depth);
          const top = depth === 0;
          const aside =
            shuffle && shuffle.index === i
              ? { x: shuffle.way === "out" ? "58%" : "-58%", rotate: shuffle.way === "out" ? 9 : -9 }
              : null;
          return (
            <motion.figure
              key={`${photo.key}-${i}`}
              className="gobj-print"
              data-top={top || undefined}
              style={{ zIndex: count - depth }}
              initial={false}
              animate={aside ?? { x: pose.x, y: pose.y, rotate: pose.rotate }}
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 28 }}
              drag={live && top && count > 1 && !reduce ? "x" : false}
              dragSnapToOrigin
              dragElastic={0.5}
              onDragEnd={onFlick}
              onClick={live && top && count > 1 ? () => go("next") : undefined}
              aria-hidden={!top || undefined}
            >
              <PrintPhoto src={GIFT_API.media(photo.key)} alt={photoAlt(photo.caption)} eager={depth < 2} />
              <figcaption className="gobj-print-caption font-hand">{photo.caption}</figcaption>
            </motion.figure>
          );
        })}
      </div>
      {!preview && !live && count > 1 && <p className="gobj-photos-controls gobj-photos-count">{count} photos</p>}
      {live && count > 1 && (
        <div className="gobj-photos-controls">
          <button type="button" className="gobj-photo-turn" aria-label="Previous photo" onClick={() => go("previous")}>
            <Arrow way="left" />
          </button>
          <span className="gobj-photos-count" aria-live="polite">
            {front + 1} of {count}
          </span>
          <button type="button" className="gobj-photo-turn" aria-label="Next photo" onClick={() => go("next")}>
            <Arrow way="right" />
          </button>
        </div>
      )}
    </article>
  );
}

function Arrow({ way }: { way: "left" | "right" }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
      <path
        d={way === "left" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type PhotoState = "loading" | "ready" | "failed";

/** The picture itself: space kept while it loads, and a plain note if it will not. */
function PrintPhoto({ src, alt, eager }: { src: string; alt: string; eager: boolean }) {
  const [state, setState] = useState<PhotoState>("loading");
  const [attempt, setAttempt] = useState(0);
  const imgRef = useRef<HTMLImageElement>(null);
  const url = attempt > 0 ? `${src}?try=${attempt}` : src;

  // A picture already in the cache may have finished before React was listening.
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete) setState(img.naturalWidth > 0 ? "ready" : "failed");
  }, [url]);

  return (
    <div className="gobj-print-photo" data-state={state}>
      {state !== "failed" ? (
        <img
          ref={imgRef}
          src={url}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          draggable={false}
          onLoad={() => setState("ready")}
          onError={() => setState("failed")}
        />
      ) : (
        <div className="gobj-print-missing" role="img" aria-label={`${alt} (didn't load)`}>
          <p>This photo didn't load.</p>
          <button
            type="button"
            className="gobj-paper-btn"
            onClick={(e) => {
              e.stopPropagation();
              setAttempt((a) => a + 1);
              setState("loading");
            }}
          >
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
