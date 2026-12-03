import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type MotionValue,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import type { Gift, LetterObject } from "../../../shared/gift";
import { sfx } from "../../sound";
import { InkUnderline } from "../../ui/effects/InkUnderline";
import { findPhrase } from "../../ui/effects/underline";
import { LINE_FADE_MS, lineIndexes, lineStep, readKey, splitWords } from "./logic/letter";
import { browserMarks } from "./logic/marks";
import { signoffLines } from "./logic/paper";
import { MEASURE_EVENT } from "./dom";
import type { ObjectProps } from "./types";

/** Each panel swings open like creased paper: quick, then a little give at the end. */
const FLAP = { type: "spring", duration: 0.9, bounce: 0.16 } as const;
/** The bottom panel starts once the top one is well on its way. */
const SECOND_FLAP_DELAY = 0.38;
/** Only the middle third shows while folded. */
const MIDDLE_THIRD = "inset(33.3333% 0 33.3333% 0)";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * How the words show: "plain" as written; "hidden" while a letter is unfolded
 * for the first time (blank paper); "writing" as its lines then appear.
 */
type Ink = "plain" | "hidden" | "writing";

interface LetterFaceProps {
  object: LetterObject;
  gift: Gift;
  preview: boolean;
  ink?: Ink;
  /** Underline the letter's chosen phrase, if it has one. */
  underline?: boolean;
  onWritten?: () => void;
}

function Words({ text }: { text: string }) {
  return (
    <>
      {splitWords(text).map((token, i) =>
        token.word ? (
          <span key={i} className="gobj-ink-word">
            {token.text}
          </span>
        ) : (
          token.text
        ),
      )}
    </>
  );
}

/** The letter as written: body and sign-off, on ruled letter paper. */
function LetterFace({ object, gift, preview, ink = "plain", underline = false, onWritten }: LetterFaceProps) {
  const lines = signoffLines(object.signoff, gift.from);
  const faceRef = useRef<HTMLDivElement>(null);
  const phraseRef = useRef<HTMLSpanElement>(null);
  const writing = ink === "writing";
  const found = ink === "plain" && underline ? findPhrase(object.body, object.underline) : null;
  const written = useRef(onWritten);
  written.current = onWritten;

  // Lines appear top to bottom: find which line each word landed on, then stagger by line.
  useLayoutEffect(() => {
    const face = faceRef.current;
    if (!writing || !face) return;
    const words = Array.from(face.querySelectorAll<HTMLElement>(".gobj-ink-word"));
    const index = lineIndexes(words.map((word) => word.offsetTop));
    const count = (index[index.length - 1] ?? 0) + 1;
    const step = lineStep(count);
    words.forEach((word, i) => {
      word.style.animationDelay = `${(index[i] ?? 0) * step}ms`;
    });
    const timer = window.setTimeout(() => written.current?.(), (count - 1) * step + LINE_FADE_MS + 80);
    return () => window.clearTimeout(timer);
  }, [writing]);

  return (
    <div ref={faceRef} className="gobj-letter-face" data-preview={preview || undefined} data-ink={ink}>
      <p className="gobj-letter-body font-hand">
        {writing ? (
          <Words text={object.body} />
        ) : found ? (
          <>
            {object.body.slice(0, found.start)}
            <span ref={phraseRef}>{object.body.slice(found.start, found.end)}</span>
            {object.body.slice(found.end)}
          </>
        ) : (
          object.body
        )}
      </p>
      {lines.length > 0 && (
        <p className="gobj-letter-signoff font-hand">
          {lines.map((line, i) => (
            <span key={i} className={writing ? "gobj-ink-word" : undefined}>
              {line}
            </span>
          ))}
        </p>
      )}
      {found && <InkUnderline of={phraseRef} within={faceRef} delay={0.3} />}
    </div>
  );
}

export function Letter(props: ObjectProps<LetterObject>) {
  if (props.preview) {
    return (
      <article className="gobj-letter sheet" aria-label={`Letter from ${props.gift.from}`}>
        <LetterFace object={props.object} gift={props.gift} preview />
      </article>
    );
  }
  return <FoldedLetter {...props} />;
}

type FoldState = "folded" | "opening" | "open";

/**
 * A letter folded in thirds: the bottom third folded up, the top third down
 * over it. Unfolding swings the top panel up and then the bottom panel down,
 * each hinged on its crease, while the paper grows to its full height.
 */
function FoldedLetter({ object, gift, held, onEvent }: ObjectProps<LetterObject>) {
  const reduce = useReducedMotion();
  const [state, setState] = useState<FoldState>("folded");
  const [ink, setInk] = useState<Ink>("plain");
  const top = useMotionValue(0);
  const bottom = useMotionValue(0);
  const full = useMotionValue(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const letterRef = useRef<HTMLElement>(null);

  const boxHeight = useTransform(() => (full.get() / 3) * (1 + clamp01(top.get()) + clamp01(bottom.get())));

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => {
      const h = el.offsetHeight;
      full.set(h);
      // Motion draws the new height on its next frame; the table lays things out (and the
      // box hands them over) before then, so the folded letter must have its size already.
      const box = boxRef.current;
      // (A transform's own value also only catches up on that frame, so work it out here.)
      if (box && box.dataset.state !== "open") {
        box.style.height = `${(h / 3) * (1 + clamp01(top.get()) + clamp01(bottom.get()))}px`;
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // The table asks again, at once, when it has just given the letter its width.
    const box = boxRef.current;
    box?.addEventListener(MEASURE_EVENT, measure);
    return () => {
      ro.disconnect();
      box?.removeEventListener(MEASURE_EVENT, measure);
    };
  }, [full, top, bottom]);

  const innerY = useTransform(() => (-full.get() / 3) * (1 - clamp01(top.get())));
  // Shadow the lifted panels cast on the middle third, strongest when they stand upright.
  const topCast = useTransform(top, (p) => 0.32 * Math.sin(Math.PI * clamp01(p)));
  const bottomCast = useTransform(bottom, (p) => 0.26 * Math.sin(Math.PI * clamp01(p)));

  function finishUnfold(firstReading: boolean) {
    setState("open");
    if (firstReading) {
      // Written out once only: from now on it is simply a letter, even if put down half-written.
      browserMarks().mark(readKey(object.id));
      setInk("writing");
    }
    requestAnimationFrame(() => letterRef.current?.focus({ preventScroll: true }));
  }

  function unfold() {
    if (state !== "folded") return;
    setState("opening");
    sfx.ribbon();
    onEvent?.({ objectId: object.id, kind: "unfold" });
    const marks = browserMarks();
    if (reduce) {
      marks.mark(readKey(object.id));
      top.set(1);
      bottom.set(1);
      finishUnfold(false);
      return;
    }
    // The first time, the paper unfolds blank and the lines then appear; after that it is just a letter.
    const firstReading = !marks.has(readKey(object.id));
    if (firstReading) setInk("hidden");
    // Open as soon as the bottom panel lies flat, not when its spring has quite finished settling.
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      stop();
      finishUnfold(firstReading);
    };
    const stop = bottom.on("change", (p) => {
      if (p >= 0.995) finish();
    });
    void animate(top, 1, FLAP);
    void animate(bottom, 1, { ...FLAP, delay: SECOND_FLAP_DELAY }).then(finish);
  }

  function written() {
    browserMarks().mark(readKey(object.id));
    setInk((was) => (was === "plain" ? was : "plain"));
  }

  // A tap, Enter or Space while the lines are still appearing puts them all down at once.
  const writing = state === "open" && ink === "writing";
  function hurry() {
    if (writing) written();
  }

  // Picked up off the table while still folded: it unfolds in the hand.
  const unfoldRef = useRef(unfold);
  unfoldRef.current = unfold;
  useEffect(() => {
    if (!held) return;
    const timer = window.setTimeout(() => unfoldRef.current(), 380);
    return () => window.clearTimeout(timer);
  }, [held]);

  const open = state === "open";
  const onTable = held === false;
  const flapInk: Ink = ink === "plain" ? "plain" : "hidden";

  return (
    <div className="gobj-letter-wrap">
      <motion.div ref={boxRef} className="gobj-letter-box" data-measure="" data-state={state} style={{ height: open ? "auto" : boxHeight }}>
        <motion.div ref={innerRef} className="gobj-letter-inner" style={{ y: open ? 0 : innerY }}>
          <article
            ref={letterRef}
            tabIndex={-1}
            className="gobj-letter sheet"
            aria-label={`Letter from ${gift.from}`}
            style={{ clipPath: open ? undefined : MIDDLE_THIRD }}
            onPointerDown={writing ? hurry : undefined}
            onKeyDown={
              writing
                ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      hurry();
                    }
                  }
                : undefined
            }
          >
            <LetterFace
              object={object}
              gift={gift}
              preview={false}
              ink={open ? ink : flapInk}
              underline={open}
              onWritten={written}
            />
            {open ? (
              <span className="gobj-letter-creases" aria-hidden />
            ) : (
              <>
                <motion.span className="gobj-letter-cast gobj-letter-cast-top" style={{ opacity: topCast }} />
                <motion.span className="gobj-letter-cast gobj-letter-cast-bottom" style={{ opacity: bottomCast }} />
              </>
            )}
          </article>
          {!open && (
            <>
              <Flap which="bottom" progress={bottom}>
                <LetterFace object={object} gift={gift} preview={false} ink={flapInk} />
              </Flap>
              <Flap which="top" progress={top} back={<span className="gobj-letter-to font-hand">For {gift.to}</span>}>
                <LetterFace object={object} gift={gift} preview={false} ink={flapInk} />
              </Flap>
            </>
          )}
        </motion.div>
        {state === "folded" && !onTable && (
          <button
            type="button"
            className="gobj-letter-button"
            aria-label={`Letter from ${gift.from}, folded. Unfold it`}
            onClick={unfold}
          />
        )}
      </motion.div>
      {state === "folded" && held === undefined && (
        <p className="gobj-hint" aria-hidden>
          Tap to unfold
        </p>
      )}
    </div>
  );
}

/**
 * One folded third of the letter. The whole sheet is drawn and clipped to
 * this third, so when it lies flat it matches the letter underneath exactly.
 */
function Flap({
  which,
  progress,
  back,
  children,
}: {
  which: "top" | "bottom";
  progress: MotionValue<number>;
  back?: ReactNode;
  children: ReactNode;
}) {
  const sign = which === "top" ? -1 : 1;
  const rotateX = useTransform(progress, (p) => sign * 180 * (1 - p));
  // Past upright the reader sees the printed side; before it, the back of the paper.
  const front = useTransform(progress, (p) => (p >= 0.5 ? 1 : 0));
  const rear = useTransform(progress, (p) => (p >= 0.5 ? 0 : 1));
  // Turned away from the lamp, the paper darkens; flat, it does not.
  const shade = useTransform(progress, (p) => 0.2 * Math.sin(Math.PI * clamp01(p)));

  return (
    <motion.div className={`gobj-flap gobj-flap-${which}`} style={{ rotateX }} aria-hidden inert>
      <motion.div className="gobj-flap-front sheet" style={{ opacity: front }}>
        {children}
      </motion.div>
      <motion.div className="gobj-flap-back sheet" style={{ opacity: rear }}>
        {back}
      </motion.div>
      <motion.div className="gobj-flap-shade" style={{ opacity: shade }} />
    </motion.div>
  );
}
