/**
 * Step three: everything in the box laid out on the table. Every word can
 * be changed; parts can be taken out (and put back), remade, or added.
 */
import { useEffect, useMemo, useState, type Dispatch, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  BACKDROP_IDS,
  PAPER_IDS,
  RIBBONS,
  RIBBON_IDS,
  type Gift,
  type MelodyId,
  type GiftObject,
  type RerollTarget,
} from "../../shared/gift";
import { MELODIES } from "../audio";
import { GiftObjectView } from "../gift/objects";
import { BACKDROP_NAME, backdropOrDefault, centreOf, revealBackdrop } from "../ui/effects";
import { NameTag } from "./Describe";
import { OBJECT_NAME, REROLL_ERROR, REROLL_LABEL, plural } from "./copy";
import {
  canAddTicket,
  canReroll,
  isBeingRewritten,
  newObjectId,
  rerollsLeft,
  type Action,
  type Draft,
} from "./draft";
import { CouponsEditor, LetterEditor, MusicBoxEditor, TicketEditor } from "./editors";
import { MiniParcel, PaperCanvas, RIBBON_NAME, paperName } from "./paper";
import { useTunePlayer } from "./tune";
import { PlayIcon, PlusIcon, StopIcon, focusFirstInvalid } from "./ui";
import { giftErrors } from "./validate";

const OBJECT_HEADING: Record<GiftObject["type"], string> = {
  letter: "Letter",
  coupons: "Promises",
  musicbox: "Music box",
  ticket: "Ticket",
  photos: "Photographs",
  voice: "Voice note",
};

const OBJECT_REROLL: Partial<Record<GiftObject["type"], RerollTarget>> = {
  letter: "letter",
  coupons: "coupons",
};

interface RerollControlProps {
  draft: Draft;
  target: RerollTarget;
  onReroll(target: RerollTarget): void;
  onStop(): void;
  tone?: "felt" | "paper";
}

/** "Write it again", or while that is happening, what is going on and a way to stop it. */
function RerollControl({ draft, target, onReroll, onStop }: RerollControlProps) {
  const running = draft.reroll?.status === "running" && draft.reroll.target === target;
  if (running) {
    return (
      <span className="mk-busy" role="status">
        <span className="mk-busy-dot" aria-hidden="true" />
        {REROLL_LABEL[target].busy}
        <button type="button" className="mk-action" onClick={onStop}>
          Stop
        </button>
      </span>
    );
  }
  return (
    <button type="button" className="mk-action" disabled={!canReroll(draft, target)} onClick={() => onReroll(target)}>
      {REROLL_LABEL[target].idle}
    </button>
  );
}

function RerollError({ draft, target, onRetry, dispatch }: { draft: Draft; target: RerollTarget; onRetry(): void; dispatch: Dispatch<Action> }) {
  const reroll = draft.reroll;
  if (!reroll || reroll.status !== "error" || reroll.target !== target || !reroll.error) return null;
  return (
    <div className="mk-felt-error" role="alert">
      <p>{REROLL_ERROR[reroll.error.code]}</p>
      <div className="flex gap-2">
        {rerollsLeft(draft) > 0 && reroll.error.code !== "declined" && (
          <button type="button" className="mk-action" onClick={onRetry}>
            Try again
          </button>
        )}
        <button type="button" className="mk-action mk-action-plain" onClick={() => dispatch({ type: "dismiss-reroll" })}>
          Dismiss
        </button>
      </div>
    </div>
  );
}

/**
 * The mark on the chosen option of a picker. There is one per picker, so
 * when the choice changes it travels from the old option to the new one,
 * arriving from whichever side it left.
 */
function Marker({ group, className }: { group: string; className: string }) {
  return (
    <motion.span
      layoutId={`mk-marker-${group}`}
      className={className}
      aria-hidden="true"
      transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.7 }}
    />
  );
}

interface WrappingPanelProps {
  draft: Draft;
  gift: Gift;
  dispatch: Dispatch<Action>;
  errorFor(key: string): string | undefined;
  touch(key: string): void;
  onReroll(target: RerollTarget): void;
  onStopReroll(): void;
}

function WrappingPanel({ draft, gift, dispatch, errorFor, touch, onReroll, onStopReroll }: WrappingPanelProps) {
  const tune = useTunePlayer();
  const { wrapping } = gift;
  const paperBusy = isBeingRewritten(draft, "paper");
  const tuneBusy = draft.reroll?.status === "running" && draft.reroll.target === "tune";
  const hasMusicBox = gift.objects.some((o) => o.type === "musicbox");
  const backdrop = backdropOrDefault(wrapping.backdrop);
  const hasWritten = Boolean(wrapping.tune || draft.spareTune);
  const tuneChoice = wrapping.tune ? "written" : wrapping.melody;
  const tuneName = wrapping.tune ? `Written for ${gift.to.trim() || "them"}` : (MELODIES.find((m) => m.id === wrapping.melody)?.name ?? "");

  // A new tune replaces the one playing.
  const tuneKey = JSON.stringify([wrapping.tune, wrapping.melody]);
  const stopTune = tune.stop;
  useEffect(() => stopTune(), [tuneKey, stopTune]);

  return (
    <section className="mk-wrap-panel" aria-labelledby="wrap-heading">
      <h2 id="wrap-heading" className="font-display text-[1.4rem] text-cream">
        Wrapping
      </h2>
      <div className="mt-4 flex justify-center py-2">
        <MiniParcel wrapping={wrapping} to={gift.to} from={gift.from} width="min(50vw, 12.5rem)" />
      </div>

      <fieldset className="mt-6" disabled={paperBusy}>
        <legend className="mk-legend">
          Paper <span className="mk-legend-value">{paperName(wrapping.paper)}</span>
        </legend>
        <div className="mt-2 flex flex-wrap gap-2.5">
          {PAPER_IDS.map((id) => (
            <label key={id} className="mk-swatch" data-checked={wrapping.paper === id || undefined}>
              <input
                type="radio"
                name="paper"
                value={id}
                className="sr-only"
                checked={wrapping.paper === id}
                onChange={() => dispatch({ type: "set-paper", paper: id })}
              />
              <PaperCanvas paper={id} className="mk-swatch-paper" />
              {wrapping.paper === id && <Marker group="paper" className="mk-marker mk-marker-paper" />}
              <span className="sr-only">{paperName(id)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset disabled={paperBusy}>
        <legend className="mk-legend">
          Ribbon <span className="mk-legend-value">{RIBBON_NAME[wrapping.ribbon]}</span>
        </legend>
        <div className="mt-2 flex flex-wrap gap-2.5">
          {RIBBON_IDS.map((id) => (
            <label key={id} className="mk-ribbon-swatch" data-checked={wrapping.ribbon === id || undefined}>
              <input
                type="radio"
                name="ribbon"
                value={id}
                className="sr-only"
                checked={wrapping.ribbon === id}
                onChange={() => dispatch({ type: "set-ribbon", ribbon: id })}
              />
              <span className="mk-ribbon-chip" style={{ background: RIBBONS[id] }} />
              {wrapping.ribbon === id && <Marker group="ribbon" className="mk-marker mk-marker-ribbon" />}
              <span className="sr-only">{RIBBON_NAME[id]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-4">
        <RerollControl draft={draft} target="wrapping" onReroll={onReroll} onStop={onStopReroll} />
        <RerollError draft={draft} target="wrapping" onRetry={() => onReroll("wrapping")} dispatch={dispatch} />
      </div>

      <fieldset className="mk-fieldset-apart">
        <legend className="mk-legend">
          Table <span className="mk-legend-value">{BACKDROP_NAME[backdrop]}</span>
        </legend>
        <p className="mt-1 text-sm text-cream/70">What the parcel sits on when they open it. This page shows it too.</p>
        <div className="mt-2.5 flex flex-wrap gap-2.5">
          {BACKDROP_IDS.map((id) => (
            <label key={id} className="mk-table-swatch" data-checked={backdrop === id || undefined}>
              <input
                type="radio"
                name="backdrop"
                value={id}
                className="sr-only"
                checked={backdrop === id}
                onChange={(event) => {
                  const from = event.currentTarget.closest("label") ?? event.currentTarget;
                  // The new table spreads out from the swatch that was pressed.
                  revealBackdrop(id, centreOf(from), () => flushSync(() => dispatch({ type: "set-backdrop", backdrop: id })));
                }}
              />
              <span className="mk-table-chip" data-backdrop={id} />
              {backdrop === id && <Marker group="table" className="mk-marker mk-marker-table" />}
              <span className="sr-only">{BACKDROP_NAME[id]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-6">
        <p className="mk-legend">The tag</p>
        <div className="mt-2">
          <NameTag
            idPrefix="edit"
            to={gift.to}
            from={gift.from}
            onChange={(field, value) => dispatch({ type: "input", field, value })}
            onBlur={touch}
            errors={{ to: errorFor("to"), from: errorFor("from") }}
          />
        </div>
      </div>

      <fieldset className="mk-fieldset-apart" disabled={tuneBusy}>
        <legend className="mk-legend">
          Tune <span className="mk-legend-value">{tuneName}</span>
        </legend>
        <p className="mt-1 text-sm text-cream/70">
          Plays as they tear the paper{hasMusicBox ? ", and again from the music box" : ""}.
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {[...(hasWritten ? [{ id: "written" as const, name: `Written for ${gift.to.trim() || "them"}` }] : []), ...MELODIES.map((m) => ({ id: m.id, name: m.name }))].map(
            (option) => {
              const checked = tuneChoice === option.id;
              return (
                <label key={option.id} className="mk-tune-option" data-checked={checked || undefined}>
                  <input
                    type="radio"
                    name="tune"
                    value={option.id}
                    className="sr-only"
                    checked={checked}
                    onChange={() => dispatch({ type: "set-melody", melody: option.id as MelodyId | "written" })}
                  />
                  {checked && <Marker group="tune" className="mk-marker mk-marker-tune" />}
                  <span className="mk-tune-name">{option.name}</span>
                </label>
              );
            },
          )}
        </div>
      </fieldset>

      <div className="mt-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {tune.playing ? (
            <button type="button" className="mk-action" onClick={tune.stop}>
              <StopIcon /> Stop
            </button>
          ) : (
            <button type="button" className="mk-action" onClick={() => tune.play(wrapping)} disabled={tuneBusy}>
              <PlayIcon /> Play the tune
            </button>
          )}
          <RerollControl draft={draft} target="tune" onReroll={onReroll} onStop={onStopReroll} />
        </div>
        <RerollError draft={draft} target="tune" onRetry={() => onReroll("tune")} dispatch={dispatch} />
      </div>
    </section>
  );
}

interface EditProps {
  draft: Draft;
  dispatch: Dispatch<Action>;
  /** Starts a fresh version; false when the box needs fixing first. */
  onReroll(target: RerollTarget): boolean;
  onStopReroll(): void;
  onBack(): void;
  onNext(): void;
}

export function Edit({ draft, dispatch, onReroll: startReroll, onStopReroll, onBack, onNext }: EditProps) {
  const gift = draft.gift!;
  const errors = useMemo(() => giftErrors(gift), [gift]);
  const [reveal, setReveal] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const [focusId, setFocusId] = useState<string | null>(null);
  const errorFor = (key: string) => (reveal || touched.has(key) ? errors[key] : undefined);
  const touch = (key: string) => setTouched((t) => (t.has(key) ? t : new Set(t).add(key)));
  const left = rerollsLeft(draft);
  const rerolling = draft.reroll?.status === "running";

  useEffect(() => {
    if (!focusId) return;
    document.getElementById(focusId)?.focus();
    setFocusId(null);
  }, [focusId]);

  // The chance to put something back lasts a few seconds.
  const removedId = draft.removed?.object.id;
  useEffect(() => {
    if (!removedId) return;
    const timer = window.setTimeout(() => dispatch({ type: "dismiss-undo" }), 9000);
    return () => window.clearTimeout(timer);
  }, [removedId, dispatch]);

  function showErrors() {
    setReveal(true);
    requestAnimationFrame(() => {
      if (!focusFirstInvalid()) document.getElementById("edit-contents")?.scrollIntoView({ block: "start" });
    });
  }

  function onReroll(target: RerollTarget) {
    if (!startReroll(target)) showErrors();
  }

  function next() {
    if (Object.keys(errors).length > 0) showErrors();
    else onNext();
  }

  function addTicket() {
    const id = newObjectId();
    dispatch({ type: "add-ticket", id });
    setFocusId(`${id}-title`);
  }

  function editorFor(object: GiftObject): ReactNode {
    const common = { dispatch, errorFor, touch, busy: isBeingRewritten(draft, object.type) };
    switch (object.type) {
      case "letter":
        return <LetterEditor object={object} {...common} rewriting={draft.reroll?.letter ?? ""} />;
      case "coupons":
        return <CouponsEditor object={object} {...common} />;
      case "musicbox":
        return <MusicBoxEditor object={object} {...common} />;
      case "ticket":
        return <TicketEditor object={object} {...common} />;
      case "photos":
      case "voice":
        // Not editable yet: shown as it will be handed over.
        return <GiftObjectView object={object} gift={gift} mode="preview" />;
    }
  }

  return (
    <section className="w-full max-w-5xl pb-36 pt-3" aria-labelledby="make-heading">
      <header className="max-w-[40rem]">
        <h1 id="make-heading" tabIndex={-1} className="font-display text-[2rem] leading-[1.05] text-cream sm:text-[2.5rem]">
          {gift.to.trim() ? `${gift.to.trim()}'s box` : "Your box"}
        </h1>
        <p className="mt-2.5 text-cream/80">
          Tap any words to change them.{" "}
          {left > 0
            ? `You can ask for a fresh version of the letter, the promises, the tune or the wrapping ${plural(left, "more time", "more times")}.`
            : "You've used all your fresh versions, but you can still change anything by hand."}
        </p>
      </header>

      <div className="mt-8 grid items-start gap-12 lg:grid-cols-[21rem_minmax(0,1fr)] lg:gap-16">
        <div>
          <WrappingPanel
            draft={draft}
            gift={gift}
            dispatch={dispatch}
            errorFor={errorFor}
            touch={touch}
            onReroll={onReroll}
            onStopReroll={onStopReroll}
          />
        </div>

        <div id="edit-contents" className="flex min-w-0 flex-col gap-10">
          <h2 className="sr-only">In the box</h2>
          {gift.objects.length === 0 && (
            <div className="mk-empty">
              <p className="font-display text-xl text-cream">The box is empty</p>
              <p className="mt-1 text-cream/75">Put back what you took out, or add a ticket below.</p>
            </div>
          )}
          {errorFor("objects") && (
            <p className="mk-felt-error" role="alert">
              {errorFor("objects")}
            </p>
          )}
          <AnimatePresence initial={false}>
            {gift.objects.map((object) => {
              const target = OBJECT_REROLL[object.type];
              const busy = isBeingRewritten(draft, object.type);
              return (
                <motion.section
                  key={object.id}
                  layout="position"
                  className="mk-object"
                  aria-labelledby={`${object.id}-heading`}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.2 } }}
                  transition={{ duration: 0.3, ease: [0.3, 0, 0.2, 1] }}
                >
                  <div className="mk-object-head">
                    <h3 id={`${object.id}-heading`} className="font-display text-lg text-cream">
                      {OBJECT_HEADING[object.type]}
                    </h3>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {target && <RerollControl draft={draft} target={target} onReroll={onReroll} onStop={onStopReroll} />}
                      <button
                        type="button"
                        className="mk-action mk-action-plain"
                        disabled={busy}
                        aria-label={`Take out ${OBJECT_NAME[object.type]}`}
                        onClick={() => dispatch({ type: "remove-object", id: object.id })}
                      >
                        Take out
                      </button>
                    </div>
                  </div>
                  {editorFor(object)}
                  {target && <RerollError draft={draft} target={target} onRetry={() => onReroll(target)} dispatch={dispatch} />}
                </motion.section>
              );
            })}
          </AnimatePresence>

          {canAddTicket(gift) && (
            <div className="mk-add-ticket">
              <p className="max-w-[46ch] text-cream/80">
                Bought something elsewhere? Add a ticket for a gift card, a subscription or a booking, with its code
                or link.
              </p>
              <button type="button" className="btn btn-quiet mt-3" onClick={addTicket}>
                <PlusIcon /> Add a ticket
              </button>
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {draft.removed && (
          <motion.div
            key={draft.removed.object.id}
            className="mk-undo"
            role="status"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.2 }}
          >
            <p>Took out {OBJECT_NAME[draft.removed.object.type]}.</p>
            <button type="button" className="mk-link" onClick={() => dispatch({ type: "undo-remove" })}>
              Put it back
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <ActionBar>
        <button type="button" className="btn btn-quiet" onClick={onBack}>
          Back
        </button>
        <button type="button" className="btn btn-primary" onClick={next} disabled={rerolling}>
          Ready to wrap
        </button>
      </ActionBar>
    </section>
  );
}

/** Buttons that stay at the bottom of the screen while the page scrolls. */
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="mk-actionbar">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">{children}</div>
    </div>
  );
}
