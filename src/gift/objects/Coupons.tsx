import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import type { CouponsObject, GiftState } from "../../../shared/gift";
import { sfx } from "../../sound";
import { capturePointer } from "./dom";
import { browserMarks, redeemKey } from "./logic/marks";
import { tearProgress } from "./logic/paper";
import { type RedeemView, type Redeemer, createRedeemer } from "./logic/redeem";
import { askerHeaders } from "../api";
import { browserFetch } from "./logic/server";
import type { GiftObjectEventHandler, ObjectProps } from "./types";

/** A torn edge: little teeth down a straight line, as card leaves it. */
function raggedEdge(side: "left" | "right", teeth = 22, depth = 4): string {
  const pts: string[] = [];
  for (let i = 0; i <= teeth; i++) {
    const y = (i / teeth) * 100;
    const out = i % 2 === 0 ? 0 : depth;
    pts.push(side === "left" ? `${out}px ${y}%` : `calc(100% - ${out}px) ${y}%`);
  }
  return side === "left"
    ? `polygon(100% 0, ${pts.join(", ")}, 100% 100%)`
    : `polygon(0 0, ${pts.join(", ")}, 0 100%)`;
}

const LEAF_TORN = raggedEdge("left");
const STUB_TORN = raggedEdge("right", 22, 3);

const NO_VIEW: RedeemView = { redeemed: [], pending: [], failed: null };
const noSubscribe = () => () => {};
const noView = () => NO_VIEW;

function failureMessage(failed: RedeemView["failed"]): string {
  if (!failed) return "";
  switch (failed.reason) {
    case "offline":
      return "Couldn't reach the server, so that coupon is back in the booklet. Check your connection and tear it again.";
    case "server":
      return "Something went wrong on our side, so that coupon is back in the booklet. Tear it again.";
    case "locked":
      return "This gift isn't ready to open yet, so that coupon is back in the booklet.";
    case "not_found":
      return "This gift can't be found any more, so that coupon couldn't be redeemed.";
    case "limit_reached":
      return "This gift has been opened by as many people as it allows, so coupons can't be redeemed here.";
  }
}

/**
 * Which coupons are redeemed, and how to redeem one. A saved gift asks the
 * server (shown stamped at once, put back if the server cannot be reached);
 * otherwise this browser remembers on its own.
 */
function useRedemptions(
  object: CouponsObject,
  preview: boolean,
  giftId: string | undefined,
  state: GiftState | undefined,
  onEvent: GiftObjectEventHandler | undefined,
) {
  const report = useRef(onEvent);
  report.current = onEvent;
  const [said, setSaid] = useState("");

  // A saved gift: the server keeps the record.
  const [redeemer] = useState<Redeemer | null>(() =>
    !preview && giftId
      ? createRedeemer({
          fetch: browserFetch,
          giftId,
          objectId: object.id,
          confirmed: state?.redeemed[object.id] ?? [],
          // The same headers the gift was loaded with: the sender's own browser answers as the sender.
      asker: () => askerHeaders(giftId),
          onConfirmed: (index) => {
            setSaid(`Redeemed: ${object.promises[index] ?? ""}`);
            report.current?.({ objectId: object.id, kind: "redeem", index });
          },
        })
      : null,
  );
  const server = useSyncExternalStore(redeemer?.subscribe ?? noSubscribe, redeemer?.get ?? noView, redeemer?.get ?? noView);
  const known = state?.redeemed[object.id];
  useEffect(() => {
    if (known) redeemer?.sync(known);
  }, [redeemer, known]);

  // No saved gift: this browser keeps the record.
  const marks = preview || redeemer ? null : browserMarks();
  const [local, setLocal] = useState<boolean[]>(() =>
    object.promises.map((_, i) => marks?.has(redeemKey(object.id, i)) ?? false),
  );

  const redeemed = redeemer ? object.promises.map((_, i) => server.redeemed.includes(i)) : local;

  function redeem(index: number) {
    if (preview || redeemed[index]) return;
    sfx.rip();
    if (redeemer) {
      void redeemer.redeem(index);
      return;
    }
    marks?.mark(redeemKey(object.id, index));
    setLocal((was) => object.promises.map((_, i) => i === index || (was[i] ?? false)));
    setSaid(`Redeemed: ${object.promises[index] ?? ""}`);
    report.current?.({ objectId: object.id, kind: "redeem", index });
  }

  // Every place in a limited gift is taken by others: asking again would only be refused again.
  const shut = server.failed?.reason === "limit_reached";
  return { redeemed, redeem, said, shut, problem: failureMessage(server.failed) };
}

export function Coupons({ object, preview, held, giftId, state, onEvent }: ObjectProps<CouponsObject>) {
  const titleId = useId();
  const { redeemed, redeem, said, shut, problem } = useRedemptions(object, preview, giftId, state, onEvent);

  const left = object.promises.length - redeemed.filter(Boolean).length;
  const bookRef = useRef<HTMLElement>(null);

  // A Redeem button that had focus goes when its coupon is torn off: hand focus to the next one, or the booklet.
  function keepFocus(index: number) {
    requestAnimationFrame(() => {
      const book = bookRef.current;
      if (!book || (document.activeElement && book.contains(document.activeElement))) return;
      const buttons = Array.from(book.querySelectorAll<HTMLButtonElement>("[data-redeem]"));
      const next = buttons.find((b) => Number(b.dataset.redeem) > index) ?? buttons[buttons.length - 1];
      (next ?? book).focus({ preventScroll: true });
    });
  }

  return (
    <article
      ref={bookRef}
      className="gobj-coupons"
      data-preview={preview || undefined}
      aria-labelledby={titleId}
      tabIndex={preview ? undefined : -1}
    >
      <header className="gobj-coupons-cover">
        <h2 id={titleId} className="font-display">
          {object.title}
        </h2>
        {!preview && <p>{left === 0 ? "All redeemed. Every one of them." : "Tear one off, or press Redeem, when you want it."}</p>}
        {!preview && <span className="gobj-sheen" aria-hidden />}
      </header>
      <ol className="gobj-coupons-leaves">
        {object.promises.map((promise, i) => (
          <Coupon
            key={i}
            promise={promise}
            index={i}
            redeemed={redeemed[i] ?? false}
            preview={preview}
            // Lying on the table it is only looked at: no buttons until it is picked up.
            live={!preview && held !== false && !shut}
            onRedeem={() => redeem(i)}
            onFocusLost={() => keepFocus(i)}
          />
        ))}
      </ol>
      {!preview && (
        <p className="gobj-coupons-problem" role="status">
          {problem}
        </p>
      )}
      {!preview && (
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
      )}
    </article>
  );
}

interface CouponProps {
  promise: string;
  index: number;
  redeemed: boolean;
  preview: boolean;
  /** Can be torn off here and now (not a preview, not lying on the table). */
  live: boolean;
  onRedeem: () => void;
  /** Its Redeem button had focus and is going away. */
  onFocusLost: () => void;
}

interface Pull {
  id: number;
  x0: number;
  width: number;
  /** Progress at the last tearing sound, so sounds follow the paper giving way, not every move. */
  heard: number;
}

/**
 * One coupon, joined to the booklet's spine by a perforation. Pull it to the
 * right and the perforation gives; or press Redeem.
 */
function Coupon({ promise, index, redeemed, live, onRedeem, onFocusLost }: CouponProps) {
  const reduce = useReducedMotion();
  const leafRef = useRef<HTMLDivElement>(null);
  const pullRef = useRef<Pull | null>(null);
  // `pull` follows the finger, 0 to 1. `torn` is 0 attached, 1 lying torn off.
  const pull = useMotionValue(0);
  const torn = useMotionValue(redeemed ? 1 : 0);
  const [freshlyTorn, setFreshlyTorn] = useState(false);
  const lean = useMemo(() => (index % 2 === 0 ? 1 : -1) * (1.4 + (index % 3) * 0.35), [index]);

  // True while the tearing-off animation runs; the coupon settles to its real state when it ends.
  const tearing = useRef(false);
  const redeemedRef = useRef(redeemed);
  redeemedRef.current = redeemed;

  /** Lies torn off if redeemed, back in the booklet if not (a rollback, or redeemed elsewhere). */
  function settle() {
    const target = redeemedRef.current ? 1 : 0;
    if (torn.get() === target) return;
    if (target === 0) setFreshlyTorn(false);
    if (reduce) torn.set(target);
    else void animate(torn, target, { type: "spring", stiffness: 260, damping: 22 });
  }

  useEffect(() => {
    if (!tearing.current) settle();
    // settle reads the latest props through refs.
  }, [redeemed]);

  const x = useTransform(() => pull.get() * 16 + torn.get() * 7);
  const rotate = useTransform(() => pull.get() * 3.5 + torn.get() * lean);

  function tearOff() {
    if (leafRef.current?.contains(document.activeElement)) onFocusLost();
    pullRef.current = null;
    tearing.current = true;
    setFreshlyTorn(true);
    onRedeem();
    const done = () => {
      tearing.current = false;
      // The server may have said no while the paper was still moving.
      settle();
    };
    if (reduce) {
      pull.set(0);
      torn.set(1);
      window.setTimeout(done, 0);
      return;
    }
    void animate(pull, 0, { duration: 0.35, ease: "easeOut" });
    void animate(torn, [0, 1.9, 1], { duration: 0.6, times: [0, 0.3, 1], ease: "easeOut" }).then(done);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (redeemed || !live || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    const el = leafRef.current;
    if (!el) return;
    pullRef.current = { id: e.pointerId, x0: e.clientX, width: el.offsetWidth, heard: 0 };
    capturePointer(el, e.pointerId);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const p = pullRef.current;
    if (!p || p.id !== e.pointerId) return;
    const progress = tearProgress(e.clientX - p.x0, p.width);
    pull.set(progress);
    if (progress > p.heard + 0.12) {
      sfx.tear(0.2 + progress * 0.6);
      p.heard = progress;
    }
    if (progress >= 1) tearOff();
  }

  function onPointerEnd(e: ReactPointerEvent<HTMLDivElement>) {
    const p = pullRef.current;
    if (!p || p.id !== e.pointerId) return;
    pullRef.current = null;
    if (reduce) pull.set(0);
    else void animate(pull, 0, { type: "spring", stiffness: 520, damping: 26 });
  }

  return (
    <li className="gobj-coupon" data-torn={redeemed || undefined}>
      <span className="gobj-coupon-stub" style={{ clipPath: redeemed ? STUB_TORN : undefined }} aria-hidden />
      <motion.div
        ref={leafRef}
        className="gobj-coupon-leaf"
        style={{ x, rotate, clipPath: redeemed ? LEAF_TORN : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <p className="gobj-coupon-promise font-hand">{promise}</p>
        {live && !redeemed && (
          <button type="button" className="gobj-paper-btn" data-redeem={index} onClick={tearOff}>
            Redeem<span className="sr-only">: {promise}</span>
          </button>
        )}
        {redeemed && (
          <motion.span
            className="gobj-stamp font-display"
            initial={freshlyTorn && !reduce ? { scale: 1.7, opacity: 0, rotate: -16 } : false}
            animate={{ scale: 1, opacity: 1, rotate: -9 }}
            transition={{ delay: 0.18, duration: 0.22, ease: [0.2, 0, 0, 1] }}
          >
            Redeemed
          </motion.span>
        )}
      </motion.div>
    </li>
  );
}
