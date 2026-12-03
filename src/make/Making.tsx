/**
 * Step two, the one worth watching: the paper is chosen and laid out, the
 * letter writes itself, promises are written, a tune is punched into a
 * strip, and each finished piece drops into the open box.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  GENERATE_STEPS,
  PAPER_IDS,
  RIBBONS,
  type CouponsObject,
  type GenerateStep,
  type Gift,
  type GiftObject,
  type GiftObjectType,
  type Wrapping,
} from "../../shared/gift";
import { MAKE_ERROR, STEP_LABEL, STEP_OBJECT, countWord, describeContents, plural } from "./copy";
import type { Build, Draft, StepStatus } from "./draft";
import { Inked, PunchStrip, holesFor, notesOf } from "./ink";
import { PaperCanvas, RIBBON_NAME, paperName } from "./paper";
import { usePlayback } from "./playback";
import { ObjectPreview, previewMelody } from "./preview";
import { Tick } from "./ui";

const EASE = [0.3, 0, 0.2, 1] as const;

/** Where things sit in the box, as a share of the box floor. */
const SLOTS = [
  { left: 6, top: 8, width: 46, rotate: -7 },
  { left: 50, top: 6, width: 44, rotate: 5 },
  { left: 12, top: 50, width: 40, rotate: 4 },
  { left: 52, top: 52, width: 40, rotate: -5 },
  { left: 30, top: 28, width: 40, rotate: 9 },
  { left: 34, top: 60, width: 36, rotate: -3 },
] as const;

type ShownStatus = StepStatus | "halted";

function stepDetail(step: GenerateStep, build: Build): string {
  const w = build.wrapping;
  switch (step) {
    case "wrapping":
      return w ? `${paperName(w.paper)}, ${RIBBON_NAME[w.ribbon].toLowerCase()} ribbon` : "";
    case "letter": {
      const letter = build.objects.find((o) => o.type === "letter");
      const words = letter?.type === "letter" ? letter.body.split(/\s+/).filter(Boolean).length : 0;
      return words ? plural(words, "word", "words") : "";
    }
    case "coupons": {
      const coupons = build.objects.find((o) => o.type === "coupons");
      return coupons?.type === "coupons" ? `${countWord(coupons.promises.length)} promises` : "";
    }
    case "tune": {
      if (!w) return "";
      if (w.tune) return plural(w.tune.notes.filter(([d]) => d !== null).length, "note", "notes");
      return previewMelody({ wrapping: w })?.name ?? "";
    }
  }
}

function StepMark({ status }: { status: ShownStatus }) {
  if (status === "done") return <Tick className="mk-step-tick" />;
  return <span className="mk-step-dot" data-status={status} />;
}

function Steps({ statuses, build }: { statuses: Record<GenerateStep, ShownStatus>; build: Build }) {
  return (
    <ol className="mk-steps" aria-label="Progress">
      {GENERATE_STEPS.map((step) => {
        const status = statuses[step];
        const detail = status === "done" ? stepDetail(step, build) : "";
        return (
          <li key={step} data-status={status}>
            <StepMark status={status} />
            <span className="mk-step-label">
              {STEP_LABEL[step]}
              <span className="sr-only">{status === "done" ? ", done" : status === "started" ? ", now" : ""}</span>
            </span>
            {detail && <span className="mk-step-detail">{detail}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** The table: a sheet of the chosen paper, a length of ribbon, and the open box on top. */
function Bench({ build, landed, gift, choosing }: { build: Build; landed: GiftObject[]; gift: Gift; choosing: boolean }) {
  const reduced = useReducedMotion();
  const [flip, setFlip] = useState(0);
  useEffect(() => {
    if (!choosing || reduced) return;
    const timer = window.setInterval(() => setFlip((n) => n + 1), 300);
    return () => window.clearInterval(timer);
  }, [choosing, reduced]);

  const chosen = build.wrapping;
  const sheet = chosen?.paper ?? (choosing ? PAPER_IDS[flip % PAPER_IDS.length] : undefined);

  return (
    <div className="mk-bench" aria-hidden="true">
      <AnimatePresence initial={false}>
        {sheet && (
          <motion.div
            key={`${sheet}-${chosen ? "chosen" : flip}`}
            className="mk-bench-paper"
            initial={{ x: "-14%", y: "4%", rotate: -13, opacity: 0 }}
            animate={{ x: 0, y: 0, rotate: -5, opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.25 } }}
            transition={chosen ? { type: "spring", stiffness: 150, damping: 19 } : { duration: 0.22, ease: EASE }}
          >
            <PaperCanvas paper={sheet} className="block h-full w-full" />
          </motion.div>
        )}
      </AnimatePresence>
      {chosen && (
        <motion.div
          key={chosen.ribbon}
          className="mk-bench-ribbon"
          style={{ background: RIBBONS[chosen.ribbon] }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.7, ease: EASE, delay: 0.25 }}
        />
      )}

      <div className="mk-box">
        <div className="mk-box-floor">
          <div className="mk-tissue mk-tissue-l" />
          <div className="mk-tissue mk-tissue-r" />
          {landed.map((object, i) => {
            const slot = SLOTS[i % SLOTS.length]!;
            return (
              <motion.div
                key={object.id}
                className="mk-slot"
                style={{ left: `${slot.left}%`, top: `${slot.top}%`, width: `${slot.width}%` }}
                initial={{ opacity: 0, y: -70, scale: 1.35, rotate: slot.rotate - 14 }}
                animate={{ opacity: 1, y: 0, scale: 1, rotate: slot.rotate }}
                transition={{ type: "spring", stiffness: 230, damping: 19 }}
              >
                <ObjectPreview object={object} gift={gift} />
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function LetterWork({ body, signoff, shown, finished }: { body: string; signoff: string; shown: number; finished: boolean }) {
  return (
    <article className="sheet mk-letter-sheet" data-lamplit>
      <p className="mk-letter-text font-hand">
        <Inked text={body} shown={shown} pen={!finished} />
      </p>
      {finished && signoff && (
        <motion.p
          className="mk-letter-signoff font-hand"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4 }}
        >
          {signoff}
        </motion.p>
      )}
    </article>
  );
}

function CouponsWork({ coupons, progress }: { coupons: CouponsObject | null; progress: number }) {
  const promises = coupons?.promises ?? ["", "", ""];
  const total = promises.reduce((n, p) => n + p.length, 0);
  let written = progress * total;
  let penPlaced = !coupons;
  return (
    <article className="sheet mk-coupons-sheet">
      <h3 className="mk-coupons-head font-display">{coupons?.title ?? " "}</h3>
      <ul>
        {promises.map((promise, i) => {
          const shown = Math.max(0, Math.min(promise.length, written));
          written -= promise.length;
          const writingHere = !penPlaced && shown < promise.length;
          if (writingHere) penPlaced = true;
          const showPen = writingHere || (!coupons && i === 0);
          return (
            <li key={i} className="font-hand">
              <Inked text={promise} shown={shown} pen={showPen} />
            </li>
          );
        })}
      </ul>
    </article>
  );
}

function TuneWork({ wrapping, title, progress }: { wrapping: Wrapping | null; title: string; progress: number }) {
  const notes = wrapping ? notesOf(wrapping.tune, previewMelody({ wrapping })) : [];
  return (
    <div className="mk-tune-work">
      <PunchStrip notes={notes} progress={notes.length ? progress : 0} />
      <p className="mt-2 text-sm text-cream/75">{title || " "}</p>
    </div>
  );
}

interface MakingProps {
  draft: Draft;
  onStop(): void;
  onRetry(): void;
  onDescribe(): void;
  onLookItOver(): void;
  onBackToBox(): void;
}

export function Making({ draft, onStop, onRetry, onDescribe, onLookItOver, onBackToBox }: MakingProps) {
  const build = draft.build!;
  const reduced = useReducedMotion() ?? false;
  // Coming back to a box that had already finished (or stopped): show where it got to, no replay.
  const [arrivedAfter] = useState(() => build.status !== "running");
  const to = draft.inputs.to.trim() || "them";
  const notes = useMemo(
    () => (build.wrapping ? notesOf(build.wrapping.tune, previewMelody({ wrapping: build.wrapping })) : []),
    [build.wrapping],
  );
  const play = usePlayback(build, reduced || arrivedAfter, holesFor(notes).length);

  const running = build.status === "running";
  const landed = build.objects.slice(0, play.landed);
  const presenting = build.objects[play.landed] ?? null;
  const settled = build.status === "done" && !presenting;
  const halted = !running && !presenting && !settled;

  const previewGift: Gift = {
    v: 1,
    to,
    from: draft.inputs.from.trim(),
    wrapping: build.wrapping ?? { paper: "confetti", ribbon: "cranberry", melody: "lullaby", tune: null },
    objects: build.objects,
  };

  const statuses = {} as Record<GenerateStep, ShownStatus>;
  for (const step of GENERATE_STEPS) {
    const type = STEP_OBJECT[step];
    let status: ShownStatus = build.steps[step];
    const made = type ? build.objects.some((o) => o.type === type) : false;
    const inBox = type ? landed.some((o) => o.type === type) : false;
    if (status === "done" && made && !inBox) status = "started";
    if (status === "started" && halted) status = "halted";
    if (step === "letter" && status === "waiting" && build.letter) status = "started";
    statuses[step] = status;
  }
  // One thing at a time: nothing after the piece on the table looks started yet.
  let reached = false;
  for (const step of GENERATE_STEPS) {
    if (reached && statuses[step] !== "halted") statuses[step] = "waiting";
    if (statuses[step] !== "done") reached = true;
  }

  // What is on the table being worked on right now.
  let workType: GiftObjectType | null = presenting?.type ?? null;
  if (!workType && running) {
    for (const step of GENERATE_STEPS) {
      const type = STEP_OBJECT[step];
      if (type && build.steps[step] === "started" && !build.objects.some((o) => o.type === type)) workType = type;
    }
  }

  let work: ReactNode = null;
  if (workType === "letter") {
    const letter = presenting?.type === "letter" ? presenting : null;
    const body = letter?.body ?? build.letter;
    work = (
      <LetterWork
        body={body}
        signoff={letter?.signoff ?? ""}
        shown={play.letterChars}
        finished={letter !== null && play.letterChars >= letter.body.length}
      />
    );
  } else if (workType === "coupons") {
    work = <CouponsWork coupons={presenting?.type === "coupons" ? presenting : null} progress={play.progress} />;
  } else if (workType === "musicbox") {
    const title = presenting?.type === "musicbox" ? presenting.title : "";
    work = <TuneWork wrapping={build.wrapping} title={title} progress={presenting ? play.progress : 0} />;
  }

  const announcement = settled
    ? `${to}'s box is ready.`
    : halted
      ? ""
      : GENERATE_STEPS.filter((s) => statuses[s] === "started").map((s) => STEP_LABEL[s])[0] ?? "";

  const heading = settled
    ? `${to}'s box is ready`
    : build.status === "stopped" && halted
      ? "You stopped it"
      : halted
        ? "The box isn't finished"
        : `Making a box for ${to}`;

  const error = build.error ? MAKE_ERROR[build.error.code] : null;
  const wrapping = build.wrapping;

  return (
    <section className="w-full max-w-5xl pb-12 pt-3" aria-labelledby="make-heading">
      <h1 id="make-heading" tabIndex={-1} className="font-display text-[2rem] leading-[1.05] text-cream sm:text-[2.5rem]">
        {heading}
      </h1>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      <div className="mt-5 grid items-start gap-7 lg:mt-8 lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)] lg:gap-14">
        <div className="flex flex-col gap-6">
          <Bench build={build} landed={landed} gift={previewGift} choosing={running && build.steps.wrapping === "started"} />
          <Steps statuses={statuses} build={build} />
        </div>

        <div className="flex min-w-0 flex-col gap-5 lg:pt-2">
          <AnimatePresence mode="wait" initial={false}>
            {work && (
              <motion.div
                key={workType}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -50, scale: 0.6, transition: { duration: 0.35, ease: EASE } }}
                transition={{ duration: 0.4, ease: EASE }}
              >
                {work}
              </motion.div>
            )}
            {settled && (
              <motion.div
                key="ready"
                className="flex flex-col items-start gap-4"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: EASE, delay: 0.25 }}
              >
                <p className="max-w-[40ch] text-[1.1rem] leading-relaxed text-cream/90">
                  Inside: {describeContents(build.objects)}
                  {wrapping ? `, on ${paperName(wrapping.paper)} paper with a ${RIBBON_NAME[wrapping.ribbon].toLowerCase()} ribbon` : ""}.
                  Read it over and change anything before you send it.
                </p>
                <button type="button" className="btn btn-primary mk-btn-big" onClick={onLookItOver}>
                  Look it over
                </button>
              </motion.div>
            )}
            {halted && (
              <motion.div
                key="halted"
                className="sheet mk-note"
                role={error ? "alert" : undefined}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: EASE }}
              >
                <h2 className="font-display text-xl leading-snug">
                  {error ? error.title : "Nothing was kept from this one"}
                </h2>
                <p className="mt-1.5 text-ink/80">
                  {error ? error.body : "Start again when you're ready, or change what you wrote about them."}
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  {(!error || error.fix === "retry") && (
                    <button type="button" className="btn btn-ink" onClick={onRetry}>
                      {error ? "Try again" : "Start again"}
                    </button>
                  )}
                  <button
                    type="button"
                    className={error?.fix === "describe" ? "btn btn-ink" : "btn mk-btn-line"}
                    onClick={onDescribe}
                  >
                    Change the description
                  </button>
                  {draft.gift && (
                    <button type="button" className="btn mk-btn-line" onClick={onBackToBox}>
                      Back to your last box
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {running && (
            <div>
              <button type="button" className="btn btn-quiet" onClick={onStop}>
                Stop
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
