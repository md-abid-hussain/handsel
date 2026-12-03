import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Phase, RoomEvent } from "../../shared/protocol";
import { attachTearInput, createTearEngine } from "../tear";
import type { PaperStyle, TearEngine } from "../tear/contract";
import { musicBox, sfx } from "../sound";
import { Ribbon, type TagText } from "./Ribbon";

/**
 * ribbon   wrapped, bow still tied
 * paper    ribbon gone, paper can be torn
 * falling  enough is torn: the rest of the paper is coming away
 * lifting  lid lifts, tissue parts
 * contents box is open
 */
export type Stage = "ribbon" | "paper" | "falling" | "lifting" | "contents";

export interface ParcelHandle {
  /** Remote: the opener pulled the ribbon. */
  untie(): void;
  /** Remote: points appended to one of the opener's strokes. */
  tear(strokeId: number, pts: number[]): void;
  /** Remote: the opener's paper came away. */
  open(): void;
  /** Rebuild from a room's event log, without animation. */
  sync(events: RoomEvent[], phase: Phase): void;
  /** Opens the parcel with no dragging: keyboard and reduced-motion path. */
  autoOpen(): void;
}

interface ParcelProps {
  paper: PaperStyle;
  ribbonColor: string;
  tag: TagText;
  /** True for the person opening; false for people watching. */
  interactive: boolean;
  onUntie?(): void;
  onTear?(strokeId: number, pts: number[]): void;
  onOpen?(): void;
  onStage?(stage: Stage): void;
}

/** Fraction of the paper that must be torn before the rest comes away. */
const OPEN_AT = 0.55;
const LID_MS = 950;
/** Stroke ids for the no-drag path; far above anything pointer input produces. */
const AUTO_STROKE_BASE = 500_000;

const ease = [0.3, 0, 0.2, 1] as const;

export const Parcel = forwardRef<ParcelHandle, ParcelProps>(function Parcel(props, ref) {
  const { paper, ribbonColor, tag, interactive } = props;
  const reduced = useReducedMotion();

  const paperRef = useRef<HTMLCanvasElement>(null);
  const scrapsRef = useRef<HTMLCanvasElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<TearEngine | null>(null);
  const timers = useRef<number[]>([]);

  const [stage, setStageState] = useState<Stage>("ribbon");
  const stageRef = useRef<Stage>("ribbon");
  const [instant, setInstant] = useState(false);

  // Latest callbacks and flags, readable from the engine's long-lived closures.
  const live = useRef(props);
  live.current = props;

  const setStage = useCallback((next: Stage) => {
    if (stageRef.current === next) return;
    stageRef.current = next;
    setStageState(next);
    live.current.onStage?.(next);
  }, []);

  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);

  const beginOpening = useCallback(
    (announce: boolean) => {
      if (stageRef.current !== "paper" && stageRef.current !== "ribbon") return;
      setStage("falling");
      sfx.rip();
      if (announce) live.current.onOpen?.();
      const falling = engineRef.current?.finish() ?? Promise.resolve();
      void falling.then(() => {
        if (stageRef.current !== "falling") return;
        setStage("lifting");
        sfx.lid();
        later(() => {
          if (stageRef.current === "lifting") setStage("contents");
        }, LID_MS);
      });
    },
    [later, setStage],
  );

  const untie = useCallback(
    (announce: boolean) => {
      if (stageRef.current !== "ribbon") return;
      sfx.ribbon();
      setStage("paper");
      if (announce) live.current.onUntie?.();
    },
    [setStage],
  );

  // The paper itself.
  useEffect(() => {
    const canvas = paperRef.current;
    if (!canvas) return;
    const engine = createTearEngine({
      canvas,
      scrapsCanvas: scrapsRef.current ?? undefined,
      style: paper,
      onProgress: (fraction) => {
        if (live.current.interactive && stageRef.current === "paper" && fraction >= OPEN_AT) {
          beginOpening(true);
        }
      },
      onTear: (info) => {
        musicBox.crank(info.distance);
        sfx.tear(info.speed > 0 ? Math.min(1, info.speed / 2.4) : 0.5);
      },
    });
    engineRef.current = engine;
    const observer = new ResizeObserver(() => engine.resize());
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      engine.destroy();
      engineRef.current = null;
    };
  }, [paper, beginOpening]);

  // Finger or mouse on the paper.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !interactive || stage !== "paper") return;
    return attachTearInput(surface, {
      onStart: () => {},
      onPoints: (strokeId, pts) => {
        engineRef.current?.addPoints(strokeId, pts);
        live.current.onTear?.(strokeId, pts);
      },
      onEnd: (strokeId) => engineRef.current?.endStroke(strokeId),
    });
  }, [interactive, stage]);

  useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t);
    },
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      untie: () => untie(false),
      tear(strokeId, pts) {
        if (stageRef.current === "ribbon") untie(false);
        if (stageRef.current === "paper") engineRef.current?.addPoints(strokeId, pts);
      },
      open: () => beginOpening(false),
      sync(events, phase) {
        for (const t of timers.current) window.clearTimeout(t);
        timers.current = [];
        const engine = engineRef.current;
        engine?.reset();
        musicBox.rewind();
        setInstant(true);
        if (phase === "wrapped") {
          setStage("ribbon");
        } else if (phase === "tearing") {
          setStage("paper");
          for (const event of events) {
            if (event.k === "tear") engine?.addPoints(event.s, event.pts, true);
          }
        } else {
          setStage("contents");
        }
        later(() => setInstant(false), 60);
      },
      autoOpen() {
        if (stageRef.current === "ribbon") untie(true);
        if (stageRef.current !== "paper") return;
        // Five zig-zag rips, fed through the same path as finger input so
        // watchers see them too.
        const strokes = 5;
        const steps = 22;
        const perStep = reduced ? 0 : 16;
        for (let s = 0; s < strokes; s++) {
          const id = AUTO_STROKE_BASE + s;
          const y0 = 0.12 + (s / (strokes - 1)) * 0.76;
          for (let i = 0; i < steps; i++) {
            const t = i / (steps - 1);
            const x = s % 2 === 0 ? 0.06 + t * 0.88 : 0.94 - t * 0.88;
            const y = Math.min(0.98, Math.max(0.02, y0 + Math.sin(t * Math.PI * 3 + s) * 0.05));
            later(
              () => {
                if (stageRef.current !== "paper") return;
                engineRef.current?.addPoints(id, [x, y]);
                live.current.onTear?.(id, [x, y]);
              },
              (s * steps + i) * perStep,
            );
          }
        }
        later(() => beginOpening(true), strokes * steps * perStep + 80);
      },
    }),
    [beginOpening, later, reduced, setStage, untie],
  );

  const lidOff = stage === "lifting" || stage === "contents";
  const paperGone = lidOff;
  const quick = instant || reduced;

  return (
    <div
      className="parcel"
      data-stage={stage}
      data-compact={stage === "contents"}
      role="group"
      aria-label={`A wrapped gift for ${tag.to}, from ${tag.from}`}
    >
      <div className="parcel-shadow" />

      <div className="parcel-layer box">
        <div className="absolute inset-[9%] grid grid-cols-2 gap-[6%] opacity-70" aria-hidden="true">
          <div className="rounded-[2px] bg-core/90" />
          <div className="rounded-[2px] bg-marigold/90" />
          <div className="col-span-2 rounded-[2px] bg-blush/90" />
        </div>
        <motion.div
          className="tissue tissue-left"
          initial={false}
          animate={lidOff ? { x: "-104%", rotate: -5 } : { x: 0, rotate: 0 }}
          transition={{ duration: quick ? 0 : 0.55, delay: quick ? 0 : 0.32, ease }}
        />
        <motion.div
          className="tissue tissue-right"
          initial={false}
          animate={lidOff ? { x: "104%", rotate: 5 } : { x: 0, rotate: 0 }}
          transition={{ duration: quick ? 0 : 0.55, delay: quick ? 0 : 0.38, ease }}
        />
      </div>

      <motion.div
        className="parcel-layer lid"
        initial={false}
        animate={
          lidOff ? { y: "-126%", rotate: -9, scale: 1.1, opacity: 0 } : { y: 0, rotate: 0, scale: 1, opacity: 1 }
        }
        transition={{ duration: quick ? 0 : 0.7, ease }}
      />

      <canvas ref={paperRef} className="parcel-layer paper" data-hidden={paperGone} aria-hidden="true" />

      <AnimatePresence initial={false}>
        {stage === "ribbon" && (
          <Ribbon
            key="ribbon"
            color={ribbonColor}
            tag={tag}
            interactive={interactive}
            instant={Boolean(quick)}
            onPull={() => untie(true)}
          />
        )}
      </AnimatePresence>

      <canvas ref={scrapsRef} className="parcel-layer scraps" data-hidden={paperGone} aria-hidden="true" />

      <div
        ref={surfaceRef}
        className="parcel-layer tear-surface"
        style={{ pointerEvents: interactive && stage === "paper" ? "auto" : "none" }}
      />
    </div>
  );
});
