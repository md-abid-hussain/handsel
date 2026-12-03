import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import type { Phase, RoomEvent } from "../../shared/protocol";
import { createTearEngine } from "../tear";
import type { PaperStyle, TearEngine } from "../tear/contract";
import { TEAR } from "../tear/tuning";
import { musicBox, sfx } from "../sound";
import { LabelCursor } from "../ui/effects";
import { Parcel, type ParcelHandle, type Stage } from "../parcel/Parcel";
import type { TagText } from "../parcel/Ribbon";
import type { Gift } from "../../shared/gift";
import { sampleItems, topFace, wrappedSides } from "./faces";
import { giftItems } from "./giftFaces";
import { WRAPPED } from "./pose";
import { ParcelScene } from "./scene";
import { RECOVERY, canDraw3D } from "./recovery";

export type { ParcelHandle, Stage };

/**
 * Direct hold of the scene, for a page that poses the parcel itself (the
 * front page scrolls it through the whole story).
 */
export interface ParcelControl {
  scene: ParcelScene;
  /** Takes the parcel out of the visitor's hands: animations stop where they are, input is off. */
  hold(): void;
  /** Gives it back wrapped, tied and with whole paper, ready to be opened again. */
  rewrap(): void;
  /** Mends the torn paper (best done while it is out of sight). */
  freshPaper(): void;
}

interface Parcel3DProps {
  paper: PaperStyle;
  ribbonColor: string;
  tag: TagText;
  /** True for the person opening; false shows the parcel without accepting input. */
  interactive: boolean;
  onUntie?(): void;
  onTear?(strokeId: number, pts: number[]): void;
  onOpen?(): void;
  onStage?(stage: Stage): void;
  /** The gift inside: what rises out of the box is drawn from it. Leave out for sample contents. */
  gift?: Gift;
  /** The things inside stay risen above the open box instead of coming forward onto the page. */
  keepContents?: boolean;
  /** Called with the scene once it is running, and with null when it goes. Never called for the flat parcel. */
  onControl?(control: ParcelControl | null): void;
}

/** Fraction of the top paper that must be torn before the rest comes away. */
const OPEN_AT = 0.42;
const AUTO_STROKE_BASE = 500_000;
/** CSS size of the hidden paper canvas; the engine multiplies by device pixel ratio. */
const PAPER_CSS = { w: 600, h: 720 };

/**
 * The parcel in 3D. Same contract as the flat `Parcel`, which it falls back
 * to when WebGL is not available.
 */
export const Parcel3D = forwardRef<ParcelHandle, Parcel3DProps>(function Parcel3D(props, ref) {
  const { paper, ribbonColor, tag, interactive, gift } = props;
  const reduced = Boolean(useReducedMotion());

  const containerRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<ParcelScene | null>(null);
  const engineRef = useRef<TearEngine | null>(null);
  const flatRef = useRef<ParcelHandle>(null);
  const timers = useRef<number[]>([]);

  const [stage, setStageState] = useState<Stage>("ribbon");
  const stageRef = useRef<Stage>("ribbon");
  const [flat, setFlat] = useState(false);
  /** Bumped to make the scene again, when its drawing context was taken and never given back. */
  const [attempt, setAttempt] = useState(0);
  /** Scenes that could not be made in a row; the flat parcel stands in meanwhile. */
  const failures = useRef(0);
  /** The visitor has begun with the flat parcel: it stays, so their opening is not thrown away. */
  const flatBegun = useRef(false);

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
      const scene = sceneRef.current;
      if (!scene) return;
      setStage("falling");
      scene.setMode("none");
      sfx.rip();
      musicBox.prepare();
      if (announce) live.current.onOpen?.();
      void scene.removePaper().then(() => {
        if (stageRef.current !== "falling") return;
        setStage("lifting");
        sfx.lid();
        later(() => sfx.shimmer(), 200);
        // A music box plays when its lid is lifted.
        later(() => void musicBox.playThrough(), 350);
        void scene.openBox(false, !live.current.keepContents).then(() => {
          if (stageRef.current !== "lifting") return;
          setStage("contents");
          sfx.tissue();
        });
      });
    },
    [later, setStage],
  );

  const untie = useCallback(
    (announce: boolean) => {
      if (stageRef.current !== "ribbon") return;
      const scene = sceneRef.current;
      if (!scene) return;
      sfx.ribbon();
      // Opening has begun: fetch the tune's recording, ready for when the lid lifts.
      musicBox.prepare();
      setStage("paper");
      scene.setMode("none");
      if (announce) live.current.onUntie?.();
      void scene.untie().then(() => {
        if (stageRef.current === "paper") scene.setMode(live.current.interactive ? "paper" : "none");
      });
    },
    [setStage],
  );

  useEffect(() => {
    const container = containerRef.current;
    const paperCanvas = paperRef.current;
    if (!container || !paperCanvas || flat) return;

    let scene: ParcelScene | null = null;
    let rebuild = 0;
    const engine = createTearEngine({
      canvas: paperCanvas,
      style: paper,
      onProgress: (fraction) => {
        if (stageRef.current === "paper" && live.current.interactive && fraction >= OPEN_AT) beginOpening(true);
      },
    });
    engineRef.current = engine;

    try {
      scene = new ParcelScene({
        container,
        top: topFace(paper, paperCanvas),
        sides: wrappedSides(paper),
        items: gift ? giftItems(gift) : sampleItems(),
        lowPower: window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 720,
        ribbonColor,
        tag,
        stripHalfWidth: TEAR.halfWidth,
        reducedMotion: reduced,
        callbacks: {
          onBowPull: () => untie(true),
          onTearFront(id, pts) {
            engine.addPoints(id, pts);
            scene?.markPaperDirty();
            live.current.onTear?.(id, pts);
          },
          onTearEnd: (id) => engine.endStroke(id),
          onTearSpeed: (speed) => sfx.tear(Math.min(1, 0.25 + speed / 2.2)),
          onContextLost() {
            // three.js asks for the context back. If it stays away while nothing has
            // happened yet, a new scene is made; once opening has begun, the scene
            // waits for it, keeping the torn paper and the stage.
            window.clearTimeout(rebuild);
            rebuild = window.setTimeout(() => {
              if (stageRef.current === "ribbon") setAttempt((n) => n + 1);
            }, RECOVERY.rebuildAfterMs);
          },
          onContextRestored() {
            window.clearTimeout(rebuild);
          },
        },
      });
    } catch {
      // No WebGL (or it failed to start): use the flat parcel instead.
      engine.destroy();
      engineRef.current = null;
      failures.current++;
      setFlat(true);
      return;
    }
    failures.current = 0;
    sceneRef.current = scene;
    // For stepping the scene by hand while checking it (development only).
    if (import.meta.env.DEV) (window as unknown as { __scene?: ParcelScene }).__scene = scene;
    scene.markPaperDirty();
    scene.setMode(live.current.interactive && stageRef.current === "ribbon" ? "bow" : "none");

    const owned = scene;
    const clearTimers = () => {
      for (const t of timers.current) window.clearTimeout(t);
      timers.current = [];
    };
    const freshPaper = () => {
      if (engine.progress <= 0) return;
      engine.reset();
      owned.markPaperDirty();
    };
    live.current.onControl?.({
      scene: owned,
      hold() {
        clearTimers();
        owned.halt();
        owned.setMode("none");
      },
      rewrap() {
        clearTimers();
        freshPaper();
        owned.setPose(WRAPPED);
        setStage("ribbon");
        owned.setMode(live.current.interactive ? "bow" : "none");
      },
      freshPaper,
    });

    return () => {
      window.clearTimeout(rebuild);
      live.current.onControl?.(null);
      for (const t of timers.current) window.clearTimeout(t);
      timers.current = [];
      scene?.dispose();
      engine.destroy();
      sceneRef.current = null;
      engineRef.current = null;
    };
  }, [paper, ribbonColor, tag.to, tag.from, gift, reduced, flat, attempt, beginOpening, untie, setStage]);

  // The flat parcel stands in; while nobody has begun with it, the 3D one is tried again.
  useEffect(() => {
    if (!flat) return;
    let timer = 0;
    const tryAgain = () => {
      if (flatBegun.current) return;
      if (canDraw3D()) {
        setFlat(false);
        return;
      }
      failures.current++;
      schedule();
    };
    const schedule = () => {
      const wait = RECOVERY.retryMs[failures.current - 1];
      if (wait !== undefined) timer = window.setTimeout(tryAgain, wait);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [flat]);

  useImperativeHandle(
    ref,
    () => ({
      untie() {
        if (flat) flatRef.current?.untie();
        else untie(false);
      },
      tear(strokeId, pts) {
        if (flat) return flatRef.current?.tear(strokeId, pts);
        if (stageRef.current === "ribbon") untie(false);
        if (stageRef.current !== "paper") return;
        engineRef.current?.addPoints(strokeId, pts);
        sceneRef.current?.markPaperDirty();
      },
      open() {
        if (flat) flatRef.current?.open();
        else beginOpening(false);
      },
      sync(events: RoomEvent[], phase: Phase) {
        if (flat) return flatRef.current?.sync(events, phase);
        const scene = sceneRef.current;
        const engine = engineRef.current;
        if (!scene || !engine) return;
        if (phase === "wrapped") return;
        void scene.untie(true);
        if (phase === "tearing") {
          setStage("paper");
          for (const event of events) {
            if (event.k === "tear") engine.addPoints(event.s, event.pts, true);
          }
          scene.markPaperDirty();
          scene.setMode(live.current.interactive ? "paper" : "none");
        } else {
          scene.setMode("none");
          void scene.removePaper(true);
          void scene.openBox(true);
          setStage("contents");
        }
      },
      autoOpen() {
        if (flat) return flatRef.current?.autoOpen();
        if (stageRef.current === "ribbon") untie(true);
        if (stageRef.current !== "paper") return;
        // A few rips fed straight to the paper, then the rest comes away.
        const strokes = 3;
        const steps = 18;
        const perStep = reduced ? 0 : 18;
        const wait = reduced ? 0 : 850;
        for (let s = 0; s < strokes; s++) {
          const id = AUTO_STROKE_BASE + s;
          const y0 = 0.22 + (s / (strokes - 1)) * 0.56;
          for (let i = 0; i < steps; i++) {
            const t = i / (steps - 1);
            const x = s % 2 === 0 ? 0.08 + t * 0.84 : 0.92 - t * 0.84;
            const y = y0 + Math.sin(t * Math.PI * 2 + s) * 0.04;
            later(
              () => {
                if (stageRef.current !== "paper") return;
                engineRef.current?.addPoints(id, [x, y]);
                sceneRef.current?.markPaperDirty();
                live.current.onTear?.(id, [x, y]);
                if (i % 3 === 0) sfx.tear(0.7);
              },
              wait + (s * steps + i) * perStep,
            );
          }
        }
        later(() => beginOpening(true), wait + strokes * steps * perStep + 120);
      },
    }),
    [beginOpening, flat, later, reduced, setStage, untie],
  );

  if (flat) {
    return (
      <Parcel
        ref={flatRef}
        paper={paper}
        ribbonColor={ribbonColor}
        tag={tag}
        interactive={interactive}
        onUntie={props.onUntie}
        onTear={props.onTear}
        onOpen={props.onOpen}
        onStage={(next) => {
          if (next !== "ribbon") flatBegun.current = true;
          props.onStage?.(next);
        }}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className="parcel3d"
      data-stage={stage}
      data-compact={stage === "contents"}
      role="group"
      aria-label={`A wrapped gift for ${tag.to}, from ${tag.from}`}
    >
      <canvas
        ref={paperRef}
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: PAPER_CSS.w,
          height: PAPER_CSS.h,
          visibility: "hidden",
          pointerEvents: "none",
        }}
      />
      {interactive && <LabelCursor label={stage === "ribbon" ? "Pull" : stage === "paper" ? "Tear" : null} />}
      {interactive && stage === "ribbon" && (
        // Hidden until a keyboard reaches it; then shown over the canvas, by the hint.
        <button
          type="button"
          className="sr-only focus:not-sr-only focus:absolute focus:bottom-6 focus:left-1/2 focus:z-10 focus:-translate-x-1/2 focus:rounded-full focus:bg-cream focus:px-5 focus:py-2.5 focus:font-semibold focus:text-ink"
          onClick={() => untie(true)}
        >
          Pull the ribbon
        </button>
      )}
    </div>
  );
});
