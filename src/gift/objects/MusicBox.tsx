import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { MusicBoxObject } from "../../../shared/gift";
import { BEAT_DISTANCE } from "../../audio/score";
import { musicBox } from "../../sound";
import {
  CRANK_DEAD_ZONE,
  angleDelta,
  crankDistance,
  createThrottle,
  holdTurnsPerSecond,
  pointerAngle,
} from "./logic/crank";
import { capturePointer } from "./dom";
import { giftMelody, pinLayout } from "./logic/melody";
import type { ObjectProps } from "./types";

/* Geometry of the works, in the SVG's own units (viewBox 0 0 260 132). */
const W = 260;
const H = 132;
const CYL = { x0: 30, x1: 230, cy: 88, r: 24 } as const;
const COMB = { x0: 42, x1: 218 } as const;
/** Where round the cylinder (degrees; -90 is its far edge) a pin meets a tooth. */
const PLUCK = -52;
const TIP_Y = CYL.cy + CYL.r * Math.sin((PLUCK * Math.PI) / 180);
/** The comb's base runs at a slant: long low teeth on the left, short high ones on the right. */
const BASE_Y_LEFT = 30;
const BASE_Y_RIGHT = 50;

/** Crank arm length and the reach of its grab area, in CSS px. */
const ARM = 40;
const CRANK_SIZE = 132;

/** A tap on "Hold to play" still turns the crank for at least this long. */
const MIN_HOLD_MS = 650;
const CRANK_EVENT_MS = 1000;

const wrap180 = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
const rad = (d: number) => (d * Math.PI) / 180;

interface Hold {
  raf: number;
  last: number;
  stopAt: number;
  started: number;
}

export function MusicBox({ object, gift, preview, held, onEvent }: ObjectProps<MusicBoxObject>) {
  // Lying on the table it is only looked at: the crank and the button work once it is picked up.
  const live = !preview && held !== false;
  const titleId = useId();
  const hintId = useId();
  const melody = useMemo(() => giftMelody(gift), [gift]);
  const layout = useMemo(() => pinLayout(melody), [melody]);
  const [crankAngle, setCrankAngle] = useState(-35);
  const [rotation, setRotation] = useState(0);
  const [holding, setHolding] = useState(false);
  const crankRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: number; angle: number } | null>(null);
  const hold = useRef<Hold | null>(null);
  const gate = useMemo(() => createThrottle(CRANK_EVENT_MS), []);
  const turnRef = useRef<(deltaDegrees: number) => void>(() => {});

  function turn(deltaDegrees: number) {
    if (!deltaDegrees) return;
    setCrankAngle((a) => a + deltaDegrees);
    musicBox.crank(crankDistance(deltaDegrees));
    setRotation(musicBox.position * 360);
    if (gate(performance.now())) onEvent?.({ objectId: object.id, kind: "crank" });
  }
  turnRef.current = turn;

  /** Hands the box this gift's tune. A no-op when it already has it, so it keeps its place. */
  function windUp() {
    musicBox.setMelody(melody);
  }

  useEffect(
    () => () => {
      if (hold.current) cancelAnimationFrame(hold.current.raf);
      hold.current = null;
    },
    [],
  );

  /* ---------- Dragging the crank round ---------- */

  function angleOf(e: ReactPointerEvent<SVGSVGElement>): number | null {
    const el = crankRef.current;
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    if (Math.hypot(e.clientX - cx, e.clientY - cy) < CRANK_DEAD_ZONE) return null;
    return pointerAngle(e.clientX, e.clientY, cx, cy);
  }

  function onCrankDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    const angle = angleOf(e);
    windUp();
    drag.current = { id: e.pointerId, angle: angle ?? crankAngle };
    capturePointer(e.currentTarget, e.pointerId);
    e.preventDefault();
  }

  function onCrankMove(e: ReactPointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const angle = angleOf(e);
    if (angle === null) return;
    const delta = angleDelta(d.angle, angle);
    d.angle = angle;
    turn(delta);
  }

  function onCrankUp(e: ReactPointerEvent<SVGSVGElement>) {
    if (drag.current?.id === e.pointerId) drag.current = null;
  }

  /* ---------- Hold to play: the crank turns itself at the tune's own tempo ---------- */

  function startHold() {
    if (hold.current) {
      hold.current.stopAt = Infinity;
      return;
    }
    windUp();
    const degreesPerSecond = holdTurnsPerSecond(melody.bpm, BEAT_DISTANCE) * 360;
    const now = performance.now();
    const h: Hold = { raf: 0, last: now, stopAt: Infinity, started: now };
    const tick = (t: number) => {
      if (hold.current !== h) return;
      const dt = Math.min(0.1, Math.max(0, (t - h.last) / 1000));
      h.last = t;
      turnRef.current(degreesPerSecond * dt);
      if (t >= h.stopAt) {
        hold.current = null;
        setHolding(false);
        return;
      }
      h.raf = requestAnimationFrame(tick);
    };
    hold.current = h;
    h.raf = requestAnimationFrame(tick);
    setHolding(true);
  }

  function endHold() {
    const h = hold.current;
    if (h) h.stopAt = Math.max(performance.now(), h.started + MIN_HOLD_MS);
  }

  function onHoldKeyDown(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (!e.repeat) startHold();
  }

  function onHoldKeyUp(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    endHold();
  }

  return (
    <figure className="gobj-mb" data-preview={preview || undefined} aria-labelledby={titleId}>
      <div className="gobj-mb-body">
        <div className="gobj-mb-box">
          <div className="gobj-mb-works">
            <Works layout={layout} rotation={rotation} />
            <svg
              ref={crankRef}
              className="gobj-mb-crank"
              viewBox={`${-CRANK_SIZE / 2} ${-CRANK_SIZE / 2} ${CRANK_SIZE} ${CRANK_SIZE}`}
              aria-hidden
              data-turning={holding || undefined}
              onPointerDown={live ? onCrankDown : undefined}
              onPointerMove={live ? onCrankMove : undefined}
              onPointerUp={live ? onCrankUp : undefined}
              onPointerCancel={live ? onCrankUp : undefined}
            >
              <Crank angle={crankAngle} preview={preview} />
            </svg>
          </div>
          <div className="gobj-mb-plate">
            <h2 id={titleId} className="font-display">
              {object.title}
            </h2>
            {!preview && <p>{melody.id === "written" ? `Written for ${gift.to}` : `Plays ${melody.name}`}</p>}
          </div>
        </div>
      </div>
      {live && (
        <figcaption className="gobj-mb-controls">
          <button
            type="button"
            className="btn btn-quiet gobj-hold"
            aria-describedby={hintId}
            data-held={holding || undefined}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              capturePointer(e.currentTarget, e.pointerId);
              startHold();
            }}
            onPointerUp={endHold}
            onPointerCancel={endHold}
            onKeyDown={onHoldKeyDown}
            onKeyUp={onHoldKeyUp}
            onBlur={endHold}
            onContextMenu={(e) => e.preventDefault()}
          >
            Hold to play
          </button>
          <span id={hintId} className="gobj-hint">
            or turn the handle round
          </span>
        </figcaption>
      )}
    </figure>
  );
}

/** The crank: an arm on the cylinder's axle, a knob to hold, and the circle it travels. */
function Crank({ angle, preview }: { angle: number; preview: boolean }) {
  const a = rad(angle);
  const kx = Math.cos(a) * ARM;
  const ky = Math.sin(a) * ARM;
  return (
    <>
      <circle r={CRANK_SIZE / 2 - 2} className="gobj-mb-crank-hit" />
      {!preview && <circle r={ARM} className="gobj-mb-crank-track" />}
      <line x1={0} y1={0} x2={kx} y2={ky} className="gobj-mb-crank-arm" />
      <circle r={9} className="gobj-mb-crank-hub" />
      <circle r={3} className="gobj-mb-crank-pin" />
      <circle cx={kx} cy={ky} r={13} className="gobj-mb-crank-knob" />
      <circle cx={kx - 3.5} cy={ky - 3.5} r={3.5} className="gobj-mb-crank-shine" />
    </>
  );
}

/**
 * Seen from above: the comb, and the brass cylinder with this tune's pins.
 * One turn of the cylinder is the whole tune, so it turns as the tune plays.
 */
function Works({ layout, rotation }: { layout: ReturnType<typeof pinLayout>; rotation: number }) {
  const count = Math.max(1, layout.teeth.length);
  const pitch = (COMB.x1 - COMB.x0) / count;
  const toothX = (i: number) => COMB.x0 + (i + 0.5) * pitch;
  const toothW = Math.max(2.5, Math.min(7, pitch * 0.6));
  const baseY = (x: number) => BASE_Y_LEFT + ((x - COMB.x0) / (COMB.x1 - COMB.x0)) * (BASE_Y_RIGHT - BASE_Y_LEFT);

  // Each pin's place on the visible face of the cylinder, and how hard it is pushing its tooth.
  const lift = new Array<number>(count).fill(0);
  const pins: Array<{ key: number; x: number; y: number; ry: number }> = [];
  layout.pins.forEach((pin, i) => {
    const phi = wrap180(pin.at * 360 - rotation + PLUCK);
    if (phi > -90 && phi < 90) {
      pins.push({ key: i, x: toothX(pin.tooth), y: CYL.cy + CYL.r * Math.sin(rad(phi)), ry: Math.max(0.5, 2.3 * Math.cos(rad(phi))) });
    }
    let push = 0;
    if (phi >= PLUCK && phi < PLUCK + 14) push = 1 - (phi - PLUCK) / 14; // bending as the pin comes up
    else if (phi < PLUCK && phi > PLUCK - 22) {
      const since = PLUCK - phi; // released: rings and settles
      push = -Math.sin(since * 0.8) * 0.5 * (1 - since / 22);
    }
    const t = lift[pin.tooth] ?? 0;
    if (Math.abs(push) > Math.abs(t)) lift[pin.tooth] = push;
  });

  // Engraved rings at each end of the cylinder, so it visibly turns even between pins.
  const rings: Array<{ key: number; y: number; ry: number }> = [];
  for (let k = 0; k < 18; k++) {
    const phi = wrap180(k * 20 - rotation);
    if (phi > -86 && phi < 86) rings.push({ key: k, y: CYL.cy + CYL.r * Math.sin(rad(phi)), ry: Math.cos(rad(phi)) });
  }

  const band = (from: number, to: number) => {
    const y0 = CYL.cy + CYL.r * Math.sin(rad(from));
    const y1 = CYL.cy + CYL.r * Math.sin(rad(to));
    return { y: y0, height: y1 - y0 };
  };

  return (
    <svg className="gobj-mb-svg" viewBox={`0 0 ${W} ${H}`} aria-hidden>
      {/* Velvet-lined tray */}
      <rect x={4} y={4} width={W - 8} height={H - 8} rx={8} className="gobj-mb-tray" />
      {/* Cylinder, shaded in flat steps like a printed drawing */}
      <rect x={CYL.x0 - 10} y={CYL.cy - 4} width={CYL.x1 - CYL.x0 + 20} height={8} rx={2} className="gobj-mb-axle" />
      <rect x={CYL.x0} y={CYL.cy - CYL.r} width={CYL.x1 - CYL.x0} height={CYL.r * 2} rx={3} className="gobj-mb-cyl" />
      <rect x={CYL.x0} {...band(-90, -62)} width={CYL.x1 - CYL.x0} className="gobj-mb-cyl-dark" />
      <rect x={CYL.x0} {...band(62, 90)} width={CYL.x1 - CYL.x0} className="gobj-mb-cyl-dark" />
      <rect x={CYL.x0} {...band(-34, -18)} width={CYL.x1 - CYL.x0} className="gobj-mb-cyl-light" />
      {rings.map((r) => (
        <g key={r.key} className="gobj-mb-ring">
          <line x1={CYL.x0 + 2} x2={CYL.x0 + 9} y1={r.y} y2={r.y} strokeOpacity={0.35 + 0.5 * r.ry} />
          <line x1={CYL.x1 - 9} x2={CYL.x1 - 2} y1={r.y} y2={r.y} strokeOpacity={0.35 + 0.5 * r.ry} />
        </g>
      ))}
      {pins.map((p) => (
        <ellipse key={p.key} cx={p.x} cy={p.y} rx={2} ry={p.ry} className="gobj-mb-pin" />
      ))}
      {/* Comb: a slanted base screwed to the bedplate, one tooth per note */}
      <path
        d={`M${COMB.x0 - 14} 12 H${COMB.x1 + 14} V${BASE_Y_RIGHT + 1} L${COMB.x0 - 14} ${BASE_Y_LEFT + 1} Z`}
        className="gobj-mb-comb-base"
      />
      {layout.teeth.map((_, i) => {
        const x = toothX(i);
        const bend = (lift[i] ?? 0) * 4.5;
        return (
          <g key={i}>
            <line x1={x} x2={x} y1={baseY(x)} y2={TIP_Y - bend} strokeWidth={toothW + 2} className="gobj-mb-tooth-edge" />
            <line x1={x} x2={x} y1={baseY(x)} y2={TIP_Y - bend} strokeWidth={toothW} className="gobj-mb-tooth" />
          </g>
        );
      })}
      <circle cx={COMB.x0 - 4} cy={20} r={3.2} className="gobj-mb-screw" />
      <circle cx={COMB.x1 + 4} cy={20} r={3.2} className="gobj-mb-screw" />
      <circle cx={(COMB.x0 + COMB.x1) / 2} cy={20} r={3.2} className="gobj-mb-screw" />
    </svg>
  );
}
