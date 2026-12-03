import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  type PanInfo,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import { GIFT_API, type PhotosObject } from "../../../shared/gift";
import { initialOrder, nextOrder, photoAlt, pixelSteps, previousOrder, printPose } from "./logic/photos";
import type { ObjectProps } from "./types";

/** A flick at least this far (CSS px), or this fast (px/s), sends the top print to the back. */
const FLICK = 56;
const FLICK_SPEED = 420;
/** How far aside a print is lifted before it goes under or onto the stack, as a share of its width. */
const ASIDE = 0.62;

const SETTLE = { type: "spring", stiffness: 300, damping: 28 } as const;
const LIFT_OUT = { duration: 0.24, ease: [0.25, 0.1, 0.25, 1] } as const;

type Way = "left" | "right";
/** One print on its way: lifted aside ("out"), then laid where it now belongs ("home"). */
type Moving = { index: number; way: Way; to: "back" | "top"; stage: "out" | "home" } | null;

/**
 * Prints of moments shared: a small stack, each with a white border, the
 * picture at its own shape and a line written under it. Flip through with
 * the buttons, the arrow keys, a tap on the top print, or a flick: the top
 * print is lifted off and tucked under, and the next one is there.
 */
export function Photos({ object, preview, held }: ObjectProps<PhotosObject>) {
  // Lying on the table the stack is only looked at; it can be flipped through once picked up.
  const live = !preview && held !== false;
  const titleId = useId();
  const reduce = useReducedMotion() ?? false;
  const count = object.photos.length;
  const [order, setOrder] = useState(() => initialOrder(count));
  const [moving, setMoving] = useState<Moving>(null);
  const title = object.title.trim();
  const front = order[0] ?? 0;

  // Set at once (state only on the next render), so two calls in one event turn one print.
  const busy = useRef(false);

  function go(way: "next" | "previous", side?: Way) {
    // A print still settling into its new place does not hold up the next turn; one still being lifted does.
    if (count < 2 || busy.current) return;
    if (reduce) {
      setOrder(way === "next" ? nextOrder : previousOrder);
      return;
    }
    busy.current = true;
    if (way === "next") {
      // The top print comes off, to the side it was pushed, and is tucked under the rest.
      setMoving({ index: front, way: side ?? "left", to: "back", stage: "out" });
    } else {
      // The bottom print is drawn out from under, to the left, and laid on top.
      setMoving({ index: order[order.length - 1] ?? front, way: side ?? "left", to: "top", stage: "out" });
    }
    setOrder(way === "next" ? nextOrder : previousOrder);
  }

  function arrived(index: number) {
    setMoving((was) => {
      if (!was || was.index !== index) return was;
      if (was.stage === "out") {
        busy.current = false;
        return { ...was, stage: "home" };
      }
      return null;
    });
  }

  // Picked up, the arrow keys turn the prints (unless something is being typed).
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (held !== true || count < 2) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "ArrowRight") goRef.current("next", "left");
      else if (event.key === "ArrowLeft") goRef.current("previous", "left");
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [held, count]);

  return (
    <article
      className="gobj-photos"
      data-preview={preview || undefined}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : count === 1 ? "A photograph" : `${count} photographs`}
      aria-roledescription={count > 1 ? "stack of photos" : undefined}
    >
      {title && (
        <p id={titleId} className="gobj-photos-label font-hand">
          {title}
        </p>
      )}
      <div className="gobj-photos-stack">
        {object.photos.map((photo, i) => {
          const depth = Math.max(0, order.indexOf(i));
          const mine = moving && moving.index === i ? moving : null;
          return (
            <Print
              key={`${photo.key}-${i}`}
              index={i}
              depth={depth}
              count={count}
              moving={mine}
              src={GIFT_API.media(photo.key)}
              caption={photo.caption}
              eager={!preview}
              reduce={reduce}
              canFlick={live && depth === 0 && count > 1 && !(moving && moving.stage === "out")}
              onArrived={() => arrived(i)}
              onFlick={(side) => go("next", side)}
              onTap={() => go("next", "left")}
            />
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

interface PrintProps {
  index: number;
  depth: number;
  count: number;
  moving: Moving;
  src: string;
  caption: string;
  eager: boolean;
  reduce: boolean;
  /** The top print of a stack that is in the hand: it can be flicked or tapped. */
  canFlick: boolean;
  onArrived(): void;
  onFlick(side: Way): void;
  onTap(): void;
}

/** One print: where it lies in the stack, and how it is lifted off and laid back. */
function Print({ index, depth, count, moving, src, caption, eager, reduce, canFlick, onArrived, onFlick, onTap }: PrintProps) {
  const ref = useRef<HTMLElement>(null);
  const pose = printPose(index, depth);
  const x = useMotionValue(pose.x);
  const y = useMotionValue(pose.y);
  const rotate = useMotionValue(pose.rotate);
  const scale = useMotionValue(1);
  // 0 lying in the stack, 1 held up off it: a deeper, softer shadow.
  const lift = useMotionValue(0);
  const shadow = useTransform(
    lift,
    (l) =>
      `0 ${1 + l * 3}px ${1 + l * 3}px rgb(0 0 0 / ${0.25 - l * 0.07}), 0 ${8 + l * 18}px ${18 + l * 22}px rgb(0 0 0 / ${0.3 + l * 0.08})`,
  );
  const [ratio, setRatio] = useState<number | null>(null);
  const dragging = useRef(false);
  const arrivedRef = useRef(onArrived);
  arrivedRef.current = onArrived;

  // Lay the print where it belongs whenever its place in the stack changes, or it is on its way.
  const stage = moving?.stage ?? null;
  useEffect(() => {
    const all = [x, y, rotate, scale, lift];
    if (reduce) {
      x.jump(pose.x);
      y.jump(pose.y);
      rotate.jump(pose.rotate);
      scale.jump(1);
      lift.jump(0);
      return;
    }
    if (moving && stage === "out") {
      const width = ref.current?.offsetWidth ?? 300;
      const sign = moving.way === "right" ? 1 : -1;
      const runs = [
        animate(x, sign * width * ASIDE, LIFT_OUT),
        animate(y, pose.y - 22, LIFT_OUT),
        animate(rotate, pose.rotate + sign * 9, LIFT_OUT),
        animate(scale, 1.04, LIFT_OUT),
        animate(lift, 1, LIFT_OUT),
      ];
      void runs[0]?.then(() => arrivedRef.current());
      return () => runs.forEach((r) => r.stop());
    }
    const runs = [
      animate(x, pose.x, SETTLE),
      animate(y, pose.y, SETTLE),
      animate(rotate, pose.rotate, SETTLE),
      animate(scale, 1, SETTLE),
      animate(lift, 0, { duration: 0.35 }),
    ];
    if (moving && stage === "home") void runs[0]?.then(() => arrivedRef.current());
    return () => runs.forEach((r) => r.stop());
    // A new pose is a new depth or a new stage; the values are stable.
  }, [depth, stage, reduce]);

  // While it is lifted aside it stays on top (going to the back) or under (coming to the top),
  // and changes layer only once it is clear of the stack.
  let z = count - depth;
  if (moving && stage === "out") z = moving.to === "back" ? count + 1 : 0;

  function onDragEnd(_: unknown, info: PanInfo) {
    // The pointer coming up at the end of a drag is not also a tap.
    window.setTimeout(() => {
      dragging.current = false;
    }, 0);
    const far = Math.abs(info.offset.x) >= FLICK || Math.abs(info.velocity.x) >= FLICK_SPEED;
    if (far) onFlick(info.offset.x > 0 ? "right" : "left");
    else {
      void animate(x, pose.x, SETTLE);
      void animate(lift, 0, { duration: 0.25 });
    }
  }

  const top = depth === 0;
  return (
    <motion.figure
      ref={ref}
      className="gobj-print"
      data-top={top || undefined}
      data-shape={ratio === null ? undefined : ratio > 1.05 ? "wide" : ratio < 0.95 ? "tall" : "square"}
      style={{
        x,
        y,
        rotate,
        scale,
        boxShadow: shadow,
        zIndex: z,
        ["--ar" as string]: ratio ?? 1,
      }}
      drag={canFlick && !reduce ? "x" : false}
      dragElastic={0.5}
      dragMomentum={false}
      onDragStart={() => {
        dragging.current = true;
        void animate(lift, 0.6, { duration: 0.15 });
      }}
      onDragEnd={onDragEnd}
      onClick={canFlick ? () => !dragging.current && onTap() : undefined}
      aria-hidden={!top || undefined}
    >
      <PrintPhoto src={src} alt={photoAlt(caption)} eager={eager || depth < 2} reduce={reduce} onShape={setRatio} />
      <figcaption className="gobj-print-caption font-hand">{caption}</figcaption>
    </motion.figure>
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

/**
 * The picture itself, at its own shape (never stretched, never cropped). While
 * it loads the print keeps its space; once it has, it resolves from coarse
 * blocks to the full picture, the way a print comes up in the developer.
 */
function PrintPhoto({
  src,
  alt,
  eager,
  reduce,
  onShape,
}: {
  src: string;
  alt: string;
  eager: boolean;
  reduce: boolean;
  onShape(ratio: number): void;
}) {
  const [state, setState] = useState<PhotoState>("loading");
  const [attempt, setAttempt] = useState(0);
  const [developing, setDeveloping] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const url = attempt > 0 ? `${src}?try=${attempt}` : src;
  const shapeRef = useRef(onShape);
  shapeRef.current = onShape;

  function ready() {
    const img = imgRef.current;
    if (!img || !(img.naturalWidth > 0)) return;
    shapeRef.current(img.naturalWidth / img.naturalHeight);
    setState("ready");
    if (!reduce) setDeveloping(true);
  }

  // A picture already in the cache may have finished before React was listening.
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete) {
      if (img.naturalWidth > 0) ready();
      else setState("failed");
    }
  }, [url]);

  // Coarse blocks to fine, a few steps, then the picture itself.
  useLayoutEffect(() => {
    if (!developing) return;
    const img = imgRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!img || !canvas || !ctx) {
      setDeveloping(false);
      return;
    }
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!(w > 0) || !(h > 0)) {
      setDeveloping(false);
      return;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const small = document.createElement("canvas");
    const sctx = small.getContext("2d");
    const steps = pixelSteps(w, h);
    let i = 0;
    let timer = 0;
    let live = true;
    const draw = () => {
      if (!live) return;
      const step = steps[i];
      if (!step || !sctx) {
        setDeveloping(false);
        return;
      }
      small.width = step.cols;
      small.height = step.rows;
      sctx.imageSmoothingEnabled = true;
      sctx.drawImage(img, 0, 0, step.cols, step.rows);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
      i += 1;
      timer = window.setTimeout(draw, step.ms);
    };
    draw();
    // Still flying out of the box: stay in coarse blocks until it lands, then come up.
    const flights = canvas.closest(".gobj-slot")?.getAnimations() ?? [];
    if (flights.length > 0) {
      window.clearTimeout(timer);
      void Promise.allSettled(flights.map((f) => f.finished)).then(() => {
        if (live) timer = window.setTimeout(draw, 40);
      });
    }
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [developing]);

  return (
    <div className="gobj-print-photo" data-state={state}>
      {state !== "failed" ? (
        <>
          <img
            ref={imgRef}
            src={url}
            alt={alt}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            draggable={false}
            onLoad={ready}
            onError={() => setState("failed")}
          />
          {developing && <canvas ref={canvasRef} className="gobj-print-develop" aria-hidden />}
        </>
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
