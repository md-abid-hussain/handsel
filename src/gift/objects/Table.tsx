/**
 * The table the things from the box lie on, and the hand that picks one up.
 *
 * On the table an object is only looked at. Pressing it picks it up: it
 * lifts from where it lies into the middle of the screen, over a dimmed
 * table, a little larger, and there it can be used (unfolded, torn,
 * scratched, cranked). Escape, "Put it back" or a press on the table puts
 * it back where it was.
 *
 * On a tablet or a laptop the objects lie side by side, packed into two or
 * three columns the way things are put down on a table; with a mouse they
 * also lie loosely askew and can be pushed about. On a phone they stay in
 * one column, where dragging would fight scrolling.
 *
 * Each object is rendered once, into an element of its own that is moved
 * between its place on the table and the hand. So whatever state it is in
 * (half-scratched foil, a turned crank, an unfolded letter) goes with it.
 */
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal, flushSync } from "react-dom";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
} from "motion/react";
import type { Gift, GiftObject, GiftState } from "../../../shared/gift";
import { useFinePointer, useMediaQuery } from "../../ui/effects/pointer";
import { askToMeasure } from "./dom";
import { GiftObjectView, tiltFor } from "./GiftObjectView";
import {
  HELD_MAX_BY_TYPE,
  HELD_MAX_SCALE,
  flipOffset,
  heldScale,
  looseRest,
  packColumns,
  pointerLean,
  tablePlan,
} from "./logic/table";
import type { GiftObjectEventHandler } from "./types";

const LIFT = { type: "spring", stiffness: 240, damping: 27, mass: 0.9 } as const;
const TILT = { stiffness: 170, damping: 20, mass: 0.6 } as const;
/** Most the held object leans toward the cursor, degrees. */
const TILT_Y = 4;
const TILT_X = 3;
const CLOSE_MS = 320;
/** The paper surfaces a pointer's light falls on, inside whatever is under it. */
const LIT = ".gobj-letter-box, .gobj-print[data-top], .gobj-coupons, .gobj-ticket, .gobj-voice, .gobj-mb-box";
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function nameOf(object: GiftObject, gift: Gift): string {
  switch (object.type) {
    case "letter":
      return `Letter from ${gift.from}`;
    case "coupons":
      return object.title;
    case "musicbox":
      return `${object.title}, a music box`;
    case "ticket":
      return object.title;
    case "photos":
      return object.title || "Photographs";
    case "voice":
      return object.title || "A voice note";
  }
}

function centreOf(el: Element) {
  const box = el.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/**
 * A soft light where the pointer is, on each paper surface of `host`: the
 * lamp the foil sheen and the lean already answer to, brought close.
 */
function shine(host: HTMLElement, x: number, y: number) {
  host.dataset.spot = "";
  for (const el of Array.from(host.querySelectorAll<HTMLElement>(LIT))) {
    const box = el.getBoundingClientRect();
    if (!(box.width > 0) || !(box.height > 0)) continue;
    el.style.setProperty("--spot-x", `${(((x - box.left) / box.width) * 100).toFixed(1)}%`);
    el.style.setProperty("--spot-y", `${(((y - box.top) / box.height) * 100).toFixed(1)}%`);
  }
}

function unshine(host: HTMLElement) {
  delete host.dataset.spot;
}

/** Stops the page behind from scrolling, without the layout jumping where scrollbars take room. */
function lockScroll(): () => void {
  const root = document.documentElement;
  const gap = window.innerWidth - root.clientWidth;
  const before = { overflow: root.style.overflow, padding: document.body.style.paddingRight };
  root.style.overflow = "hidden";
  if (gap > 0) document.body.style.paddingRight = `${gap}px`;
  return () => {
    root.style.overflow = before.overflow;
    document.body.style.paddingRight = before.padding;
  };
}

/** Makes everything in `scene` except `keep` unreachable; returns the undo. */
function setAside(scene: Element, keep: Element): () => void {
  const changed: Element[] = [];
  for (const child of Array.from(scene.children)) {
    if (child === keep || child.hasAttribute("inert")) continue;
    child.setAttribute("inert", "");
    changed.push(child);
  }
  return () => changed.forEach((el) => el.removeAttribute("inert"));
}

export interface GiftTableProps {
  gift: Gift;
  giftId?: string | undefined;
  state?: GiftState | undefined;
  onEvent?: GiftObjectEventHandler | undefined;
}

export function GiftTable({ gift, giftId, state, onEvent }: GiftTableProps) {
  const fine = useFinePointer();
  const roomy = useMediaQuery("(min-width: 720px)");
  const wide = useMediaQuery("(min-width: 900px)");
  const count = gift.objects.length;
  // Side by side from a tablet up; loose and pushable only with a mouse on a wide screen.
  const spread = roomy && count > 1;
  const loose = spread && fine && wide;
  const tableRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<HTMLDivElement>(null);
  const [order, setOrder] = useState<string[]>([]);

  // Packs the things into columns. Written straight to the page, before it is
  // painted, so whoever measures where they lie (the box handing them over)
  // finds them there; and again whenever one changes size (a letter unfolds).
  useLayoutEffect(() => {
    const table = tableRef.current;
    const items = itemsRef.current;
    if (!table || !items) return;
    const slots = () => Array.from(items.children).filter((el): el is HTMLElement => el.classList.contains("gobj-slot"));
    if (!spread) {
      items.style.removeProperty("height");
      items.style.removeProperty("--gobj-col-w");
      for (const slot of slots()) {
        slot.style.removeProperty("--gx");
        slot.style.removeProperty("--gy");
      }
      return;
    }
    let frame = 0;
    let last = "";
    const lay = () => {
      frame = 0;
      const width = items.clientWidth;
      const plan = tablePlan(width, count);
      items.style.setProperty("--gobj-col-w", `${plan.columnWidth}px`);
      askToMeasure(items);
      const all = slots();
      const packed = packColumns(
        all.map((slot) => slot.offsetHeight),
        plan,
      );
      const left = Math.max(0, (width - packed.width) / 2);
      const key = packed.at.map((p) => `${p.x},${p.y}`).join(" ") + ` ${packed.height} ${left}`;
      if (key === last) return;
      last = key;
      all.forEach((slot, i) => {
        const at = packed.at[i];
        if (!at) return;
        slot.style.setProperty("--gx", `${Math.round(left + at.x)}px`);
        slot.style.setProperty("--gy", `${Math.round(at.y)}px`);
      });
      items.style.height = `${Math.ceil(packed.height)}px`;
    };
    lay();
    const again = () => {
      if (!frame) frame = requestAnimationFrame(lay);
    };
    const observer = new ResizeObserver(again);
    observer.observe(table);
    for (const slot of slots()) observer.observe(slot);
    // From here on, things that move over slide across the table rather than jump.
    let settle = requestAnimationFrame(() => {
      settle = requestAnimationFrame(() => {
        items.dataset.settled = "";
      });
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(settle);
      delete items.dataset.settled;
    };
  }, [spread, count]);

  const raise = (id: string) => setOrder((was) => (was[was.length - 1] === id ? was : [...was.filter((x) => x !== id), id]));

  return (
    <div
      ref={tableRef}
      className="gobj-table"
      data-layout={loose ? "loose" : spread ? "spread" : "stack"}
    >
      <p className="gobj-hint gobj-table-hint">
        {loose
          ? "Pick anything up to use it, or push things about the table."
          : fine
            ? "Pick anything up to use it."
            : "Tap anything to pick it up."}
      </p>
      <div ref={itemsRef} className="gobj-table-items">
        {gift.objects.map((object, i) => (
          <TableItem
            key={object.id}
            object={object}
            gift={gift}
            index={i}
            loose={loose}
            bounds={tableRef}
            z={order.indexOf(object.id) + 1}
            onRaise={() => raise(object.id)}
            giftId={giftId}
            state={state}
            onEvent={onEvent}
          />
        ))}
      </div>
    </div>
  );
}

interface TableItemProps {
  object: GiftObject;
  gift: Gift;
  index: number;
  loose: boolean;
  bounds: RefObject<HTMLDivElement | null>;
  z: number;
  onRaise(): void;
  giftId?: string | undefined;
  state?: GiftState | undefined;
  onEvent?: GiftObjectEventHandler | undefined;
}

type Phase = "table" | "held" | "returning";

interface Held {
  /** The object's own width and height on the table, CSS px. */
  width: number;
  height: number;
  scale: number;
  /**
   * The most it has been, or will be, tall in the hand (a folded letter's
   * unfolded height). The hand keeps that much room, so the object never
   * jumps as it grows or shrinks.
   */
  room: number;
}

function TableItem({ object, gift, index, loose, bounds, z, onRaise, giftId, state, onEvent }: TableItemProps) {
  const reduce = useReducedMotion() ?? false;
  const fine = useFinePointer();
  const [host] = useState(() => {
    const el = document.createElement("div");
    el.className = "gobj-host";
    return el;
  });
  const [phase, setPhase] = useState<Phase>("table");
  const [held, setHeld] = useState<Held | null>(null);
  const [scene, setScene] = useState<Element | null>(null);
  const placeRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const pickRef = useRef<HTMLButtonElement>(null);
  const undo = useRef<Array<() => void>>([]);
  const dragged = useRef(0);
  const pressed = useRef(false);

  const rest = loose ? looseRest(index) : { dx: 0, dy: 0, rotate: tiltFor(index) };

  // Where it has been pushed to, and the swing that pushing gives it.
  const dragX = useMotionValue(0);
  const dragY = useMotionValue(0);
  const swing = useSpring(useTransform(useVelocity(dragX), [-1800, 0, 1800], [-7, 0, 7], { clamp: true }), {
    stiffness: 220,
    damping: 16,
  });
  const slotRotate = useTransform(() => rest.rotate + (loose ? swing.get() : 0));

  // The lift between table and hand, and the lean toward the cursor while held.
  const liftX = useMotionValue(0);
  const liftY = useMotionValue(0);
  const liftScale = useMotionValue(1);
  const liftRotate = useMotionValue(0);
  const tiltX = useSpring(0, TILT);
  const tiltY = useSpring(0, TILT);

  // The host goes into its place as soon as the place exists: a ref is set
  // before the object's own layout effects run, so the object (a folded
  // letter measuring itself) is already in the page when it measures.
  const setPlace = useCallback(
    (el: HTMLDivElement | null) => {
      placeRef.current = el;
      if (el && !host.isConnected) el.appendChild(host);
    },
    [host],
  );
  useLayoutEffect(() => () => host.remove(), [host]);

  // Back in one column, nothing stays pushed aside.
  useEffect(() => {
    if (loose) return;
    dragX.set(0);
    dragY.set(0);
  }, [loose, dragX, dragY]);

  useEffect(
    () => () => {
      undo.current.forEach((fn) => fn());
      undo.current = [];
    },
    [],
  );

  // The hand is as tall as what it holds, which changes (a letter unfolds).
  useEffect(() => {
    if (phase !== "held") return;
    const observer = new ResizeObserver(() => {
      const height = host.offsetHeight;
      setHeld((was) =>
        was && Math.abs(was.height - height) > 0.5 ? { ...was, height, room: Math.max(was.room, height) } : was,
      );
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, [phase, host]);

  function settle(from: { x: number; y: number; scale: number; rotate: number }) {
    liftX.jump(from.x);
    liftY.jump(from.y);
    liftScale.jump(from.scale);
    liftRotate.jump(from.rotate);
    if (reduce) {
      liftX.jump(0);
      liftY.jump(0);
      liftScale.jump(1);
      liftRotate.jump(0);
      return;
    }
    void animate(liftX, 0, LIFT);
    void animate(liftY, 0, LIFT);
    void animate(liftScale, 1, LIFT);
    void animate(liftRotate, 0, LIFT);
  }

  function pickUp() {
    const place = placeRef.current;
    if (phase !== "table" || !place) return;
    if (performance.now() - dragged.current < 250) return;
    const width = host.offsetWidth;
    const height = host.offsetHeight;
    if (!(width > 0)) return;
    const from = centreOf(host);
    const rotation = slotRotate.get();
    // A folded letter is as tall as it will be unfolded, for this purpose.
    const full = Math.max(height, host.scrollHeight);
    const scale = heldScale(
      width,
      full,
      document.documentElement.clientWidth,
      window.innerHeight,
      HELD_MAX_BY_TYPE[object.type] ?? HELD_MAX_SCALE,
    );
    const container = place.closest(".scene") ?? document.body;

    flushSync(() => {
      setScene(container);
      setHeld({ width, height, scale, room: full });
      setPhase("held");
    });
    const stage = stageRef.current;
    const dialog = dialogRef.current;
    if (!stage || !dialog) return;

    undo.current.push(lockScroll(), setAside(container, dialog));
    host.style.width = `${width}px`;
    host.style.transform = `scale(${scale})`;
    host.style.setProperty("--sheen", reduce ? "0.5" : "0");
    stage.appendChild(host);

    const offset = flipOffset(from, centreOf(host), scale);
    settle({ x: offset.x, y: offset.y, scale: 1 / scale, rotate: rotation });
    if (!reduce) {
      // The lamp crosses anything shiny once as it comes up.
      void animate(0, 1, {
        duration: 1.15,
        delay: 0.2,
        ease: [0.3, 0, 0.2, 1],
        onUpdate: (v) => host.style.setProperty("--sheen", v.toFixed(3)),
      });
    }
    dialog.focus({ preventScroll: true });
  }

  function putBack() {
    const place = placeRef.current;
    if (phase !== "held" || !place || !held) return;
    const from = centreOf(host);
    tiltX.jump(0);
    tiltY.jump(0);
    unshine(host);
    host.style.width = "";
    host.style.transform = "";
    host.style.removeProperty("--sheen");
    place.appendChild(host);
    undo.current.forEach((fn) => fn());
    undo.current = [];

    const offset = flipOffset(from, centreOf(host));
    settle({ x: offset.x, y: offset.y, scale: held.scale, rotate: -slotRotate.get() });
    flushSync(() => setPhase("returning"));
    pickRef.current?.focus({ preventScroll: true });
    window.setTimeout(
      () => {
        setPhase((now) => (now === "returning" ? "table" : now));
        setHeld((was) => (was ? null : was));
      },
      reduce ? 0 : CLOSE_MS,
    );
  }

  function onDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      putBack();
      return;
    }
    if (event.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const stops = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => !el.closest("[inert]") && el.getClientRects().length > 0,
    );
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function lean(event: ReactPointerEvent<HTMLDivElement>) {
    const stage = stageRef.current;
    if (!fine || reduce || event.pointerType === "touch" || pressed.current || phase !== "held" || !stage) return;
    shine(host, event.clientX, event.clientY);
    const at = pointerLean(event.clientX, event.clientY, stage.getBoundingClientRect());
    tiltY.set(at.x * TILT_Y);
    tiltX.set(-at.y * TILT_X);
    // Foil catches the lamp on the side away from the lean, like a reflection.
    host.style.setProperty("--sheen", (0.5 + at.x * 0.38).toFixed(3));
  }

  function level() {
    tiltX.set(0);
    tiltY.set(0);
    unshine(host);
  }

  // Escape puts it back even when focus has fallen out of the hand (a button
  // that went away as it was used).
  const putBackRef = useRef(putBack);
  putBackRef.current = putBack;
  useEffect(() => {
    if (phase !== "held") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      putBackRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [phase]);

  /** The light follows a mouse over the object where it lies. Never on touch. */
  function spot(event: ReactPointerEvent<HTMLDivElement>) {
    if (!fine || reduce || event.pointerType === "touch" || phase !== "table") return;
    shine(host, event.clientX, event.clientY);
  }

  const name = nameOf(object, gift);
  const isHeld = phase === "held";

  return (
    <motion.div
      className="gobj-slot"
      data-phase={phase}
      style={{ zIndex: phase === "table" ? z : 60 }}
      variants={{
        packed: { opacity: 0, y: -70, scale: 0.8 },
        out: { opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 230, damping: 21 } },
      }}
    >
      <motion.div
        className="gobj-slot-inner"
        style={{ x: dragX, y: dragY, rotate: slotRotate, left: rest.dx, top: rest.dy }}
        drag={loose && phase === "table"}
        dragConstraints={bounds}
        dragElastic={0.14}
        dragTransition={{ power: 0.14, timeConstant: 220, bounceStiffness: 320, bounceDamping: 30 }}
        whileDrag={{ scale: 1.03 }}
        onPointerDown={onRaise}
        onPointerMove={spot}
        onPointerLeave={() => unshine(host)}
        onDragStart={() => {
          dragged.current = Number.POSITIVE_INFINITY;
        }}
        onDragEnd={() => {
          dragged.current = performance.now();
        }}
      >
        <div ref={setPlace} className="gobj-place" style={held ? { minHeight: held.height } : undefined} />
        {!isHeld && (
          <button
            ref={pickRef}
            type="button"
            className="gobj-pick"
            aria-label={`${name}. Pick it up`}
            aria-haspopup="dialog"
            onClick={pickUp}
          />
        )}
      </motion.div>

      {createPortal(
        <motion.div
          className="gobj-lift"
          style={{ x: liftX, y: liftY, scale: liftScale, rotate: liftRotate, rotateX: tiltX, rotateY: tiltY, transformPerspective: 1100 }}
        >
          <div inert={!isHeld}>
            <GiftObjectView
              object={object}
              gift={gift}
              mode="open"
              held={isHeld}
              giftId={giftId}
              state={state}
              onEvent={onEvent}
            />
          </div>
        </motion.div>,
        host,
      )}

      {phase !== "table" &&
        scene &&
        createPortal(
          <div
            ref={dialogRef}
            className="gobj-held"
            data-phase={phase}
            role="dialog"
            aria-modal="true"
            aria-label={`${name}, picked up`}
            tabIndex={-1}
            inert={phase === "returning"}
            onKeyDown={onDialogKeyDown}
          >
            <div className="gobj-held-dim" />
            <div
              className="gobj-held-scroll"
              onClick={(event) => {
                if (event.target === event.currentTarget) putBack();
              }}
              onPointerMove={lean}
              onPointerLeave={level}
              onPointerDown={() => {
                pressed.current = true;
                level();
              }}
              onPointerUp={() => {
                pressed.current = false;
              }}
              onPointerCancel={() => {
                pressed.current = false;
              }}
            >
              <div className="gobj-held-bar">
                <button type="button" className="btn btn-quiet gobj-put-back" onClick={putBack}>
                  Put it back
                </button>
              </div>
              <div
                ref={stageRef}
                className="gobj-held-stage"
                style={
                  held
                    ? { width: held.width * held.scale, height: Math.max(held.height, held.room) * held.scale }
                    : undefined
                }
              />
            </div>
          </div>,
          scene,
        )}
    </motion.div>
  );
}
