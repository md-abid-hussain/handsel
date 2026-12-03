/** The last two steps: wrapping the box, then looking it over and sending it. */
import { useEffect, useMemo, useRef, useState, type Dispatch } from "react";
import { createPortal, flushSync } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { BACKDROP_IDS, GIFT_LIMITS, PAPER_IDS, RIBBONS, RIBBON_IDS, type Gift, type GiftObject, type MelodyId } from "../../shared/gift";
import { MELODIES } from "../audio";
import { GiftObjectView } from "../gift/objects";
import { PackingTable } from "../parcel3d/PackingTable";
import { ParcelPreview } from "../parcel3d/ParcelPreview";
import { BACKDROP_NAME, backdropOrDefault, centreOf, revealBackdrop } from "../ui/effects";
import { saveGift, type SaveResult } from "./api";
import { STEP_NAME, capitalised, describeContents, openLimitLine } from "./copy";
import { directional } from "./direction";
import { BAR_END, type StepProps } from "./Frame";
import { OPEN_LIMITS, buildGift, parseLocalTime, ribbonClashes, toLocalTime, type Action, type Draft, type Step } from "./draft";
import { MiniParcel, PaperCanvas, RIBBON_NAME, paperName } from "./paper";
import { useTunePlayer } from "./tune";
import { PlayIcon, StopIcon } from "./ui";
import { firstProblemStep, readyGift } from "./validate";

/**
 * The mark on the chosen option of a picker. There is one per picker, so
 * when the choice changes it travels from the old option to the new one,
 * arriving from whichever side it left.
 */
function Marker({ group, className, radius }: { group: string; className: string; radius?: number }) {
  return (
    <motion.span
      layoutId={`mk-marker-${group}`}
      className={className}
      // Given here rather than in CSS so the corners keep their shape while the mark stretches between options of different widths.
      style={radius === undefined ? undefined : { borderRadius: radius }}
      aria-hidden="true"
      transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.7 }}
    />
  );
}

/* ---------- 7. Wrapping ---------- */

interface WrappingStepProps extends StepProps {
  draft: Draft;
  dispatch: Dispatch<Action>;
}

export function WrappingStep({ draft, dispatch, errorFor, touch }: WrappingStepProps) {
  const tune = useTunePlayer();
  const { wrapping } = draft;
  const backdrop = backdropOrDefault(wrapping.backdrop);
  const hasWritten = Boolean(wrapping.tune || draft.spareTune);
  const tuneChoice = wrapping.tune ? "written" : wrapping.melody;
  const to = draft.to.trim() || "them";
  const tuneName = wrapping.tune ? `Written for ${to}` : (MELODIES.find((m) => m.id === wrapping.melody)?.name ?? "");
  const openError = errorFor("openAt");
  const timed = draft.openAt !== "";
  const [limits] = useState(() => {
    const now = new Date();
    const year = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
    return { min: toLocalTime(now), max: toLocalTime(year), tomorrow: toLocalTime(new Date(now.getTime() + 24 * 60 * 60 * 1000)) };
  });

  // A new tune replaces the one playing.
  const tuneKey = JSON.stringify([wrapping.tune, wrapping.melody]);
  const stopTune = tune.stop;
  useEffect(() => stopTune(), [tuneKey, stopTune]);

  const opens = parseLocalTime(draft.openAt);

  return (
    <div className="mk-wrap-panel grid items-start gap-10 lg:gap-14">
      <div className="mk-wrap-parcel flex justify-center py-2 lg:sticky lg:top-6">
        <ParcelPreview
          wrapping={wrapping}
          to={draft.to}
          from={draft.from}
          fallback={<MiniParcel wrapping={wrapping} to={draft.to} from={draft.from} width="min(52vw, 13.5rem)" />}
        />
      </div>

      <div className="min-w-0">
        <fieldset>
          <legend className="mk-legend">
            Paper <span className="mk-legend-value">{paperName(wrapping.paper)}</span>
          </legend>
          <div className="mt-2 flex flex-wrap gap-2.5">
            {PAPER_IDS.map((id, i) => (
              <label key={id} className="mk-swatch" data-checked={wrapping.paper === id || undefined} {...directional(i)}>
                <input
                  type="radio"
                  name="paper"
                  value={id}
                  className="sr-only"
                  checked={wrapping.paper === id}
                  onChange={() => dispatch({ type: "set-paper", paper: id })}
                />
                <PaperCanvas paper={id} className="mk-swatch-paper" />
                <span className="mk-wash" aria-hidden="true" />
                {wrapping.paper === id && <Marker group="paper" className="mk-marker mk-marker-paper" />}
                <span className="sr-only">{paperName(id)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mk-legend">
            Ribbon{" "}
            <span className="mk-legend-value">
              {RIBBON_NAME[wrapping.ribbon]}
              {ribbonClashes(wrapping.paper, wrapping.ribbon)
                ? ", hard to see on this paper"
                : draft.ribbonChosen
                  ? ""
                  : ", matched to the paper until you pick one"}
            </span>
          </legend>
          <div className="mt-2 flex flex-wrap gap-2.5">
            {RIBBON_IDS.map((id, i) => (
              <label
                key={id}
                {...directional(i)}
                className="mk-ribbon-swatch"
                data-checked={wrapping.ribbon === id || undefined}
                data-clash={ribbonClashes(wrapping.paper, id) || undefined}
              >
                <input
                  type="radio"
                  name="ribbon"
                  value={id}
                  className="sr-only"
                  checked={wrapping.ribbon === id}
                  onChange={() => dispatch({ type: "set-ribbon", ribbon: id })}
                />
                <span className="mk-wash" aria-hidden="true" />
                <span className="mk-ribbon-chip" style={{ background: RIBBONS[id] }} />
                {wrapping.ribbon === id && <Marker group="ribbon" className="mk-marker mk-marker-ribbon" />}
                <span className="sr-only">
                  {RIBBON_NAME[id]}
                  {ribbonClashes(wrapping.paper, id) ? ", a poor match: the same colour as this paper" : ""}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mk-legend">
            Table <span className="mk-legend-value">{BACKDROP_NAME[backdrop]}</span>
          </legend>
          <p className="mt-1 text-sm text-cream/70">What the parcel sits on when they open it. This page shows it too.</p>
          <div className="mt-2.5 flex flex-wrap gap-2.5">
            {BACKDROP_IDS.map((id, i) => (
              <label key={id} className="mk-table-swatch" data-checked={backdrop === id || undefined} {...directional(i)}>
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
                <span className="mk-wash" aria-hidden="true" />
                {backdrop === id && <Marker group="table" className="mk-marker mk-marker-table" />}
                <span className="sr-only">{BACKDROP_NAME[id]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mk-legend">
            Tune <span className="mk-legend-value">{tuneName}</span>
          </legend>
          <p className="mt-1 text-sm text-cream/70">A music box plays it when the lid lifts.</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {[...(hasWritten ? [{ id: "written" as const, name: `Written for ${to}` }] : []), ...MELODIES.map((m) => ({ id: m.id, name: m.name }))].map(
              (option, i) => {
                const checked = tuneChoice === option.id;
                return (
                  <label key={option.id} className="mk-tune-option" data-checked={checked || undefined} {...directional(i)}>
                    <input
                      type="radio"
                      name="tune"
                      value={option.id}
                      className="sr-only"
                      checked={checked}
                      onChange={() => dispatch({ type: "set-melody", melody: option.id as MelodyId | "written" })}
                    />
                    {checked && <Marker group="tune" className="mk-marker mk-marker-tune" radius={20} />}
                    <span className="mk-wash" aria-hidden="true" />
                    <span className="mk-tune-name">{option.name}</span>
                  </label>
                );
              },
            )}
          </div>
          <div className="mt-3">
            {tune.playing ? (
              <button type="button" className="mk-action" onClick={tune.stop}>
                <StopIcon /> Stop
              </button>
            ) : (
              <button type="button" className="mk-action" onClick={() => tune.play(wrapping)}>
                <PlayIcon /> Play the tune
              </button>
            )}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mk-legend">When it can be opened</legend>
          <div className="mt-2 grid gap-1">
            <label className="mk-radio mk-radio-felt">
              <input type="radio" name="open-when" checked={!timed} onChange={() => dispatch({ type: "text", field: "openAt", value: "" })} />
              <span>As soon as they have the link</span>
            </label>
            <label className="mk-radio mk-radio-felt">
              <input
                type="radio"
                name="open-when"
                checked={timed}
                onChange={() => dispatch({ type: "text", field: "openAt", value: limits.tomorrow })}
              />
              <span>
                Not before a date and time
                <small>Until then the link shows the wrapped parcel and when it opens.</small>
              </span>
            </label>
          </div>
          {timed && (
            <div className="mk-field mt-3 max-w-[17rem]">
              <label htmlFor="open-at" className="mk-label mk-label-dark">
                Open on
              </label>
              <input
                id="open-at"
                type="datetime-local"
                className="mk-input"
                value={draft.openAt}
                min={limits.min}
                max={limits.max}
                aria-invalid={openError ? true : undefined}
                aria-describedby="open-at-note"
                onChange={(event) => dispatch({ type: "text", field: "openAt", value: event.target.value || limits.tomorrow })}
                onBlur={() => touch("openAt")}
              />
              <p id="open-at-note" className={openError ? "mk-error mk-error-felt mt-1.5" : "mt-1.5 text-sm text-cream/70"}>
                {openError ??
                  (opens
                    ? `Your time: ${opens.toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}.`
                    : "")}
              </p>
            </div>
          )}
        </fieldset>

        <fieldset>
          <legend className="mk-legend">Who can open it</legend>
          <div className="mt-2 grid gap-1">
            <label className="mk-radio mk-radio-felt">
              <input
                type="radio"
                name="open-who"
                checked={draft.openLimit === null}
                onChange={() => dispatch({ type: "set-open-limit", limit: null })}
              />
              <span>Anyone with the link</span>
            </label>
            <label className="mk-radio mk-radio-felt">
              <input
                type="radio"
                name="open-who"
                checked={draft.openLimit !== null}
                onChange={() => dispatch({ type: "set-open-limit", limit: 1 })}
              />
              <span>
                Only the first few people who open it
                <small>Everyone after them sees the wrapped parcel and can't get in.</small>
              </span>
            </label>
          </div>
          {draft.openLimit !== null && (
            <div className="mk-field mt-3 max-w-[22rem]">
              <label htmlFor="open-limit" className="mk-label mk-label-dark">
                How many
              </label>
              <select
                id="open-limit"
                className="mk-input mk-select"
                value={draft.openLimit}
                aria-describedby="open-limit-note"
                onChange={(event) => dispatch({ type: "set-open-limit", limit: Number(event.target.value) })}
              >
                {OPEN_LIMITS.map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? "Only the first person" : `The first ${n} people`}
                  </option>
                ))}
              </select>
              <p id="open-limit-note" className="mt-1.5 text-sm text-cream/70">
                Each browser that opens the link counts as one person, and can come back to it.
                {draft.openLimit === 1
                  ? ` So ${to === "them" ? "they" : to} can open it only on the phone or computer they use first; on any other, it stays shut.`
                  : " Opening it on a second phone or computer takes a second place."}
              </p>
            </div>
          )}
        </fieldset>
      </div>
    </div>
  );
}

/* ---------- 8. Look it over and send ---------- */

const SAVE_PROBLEM: Record<Exclude<SaveResult, { ok: true }>["reason"], string> = {
  offline: "That didn't reach us. Check your connection and try again.",
  busy: "A lot of gifts are being wrapped right now. Try again in a minute.",
  refused: "Something in the box couldn't be saved. Go back and check each part, then try again.",
  server: "That didn't save. Try again in a moment.",
};

const OBJECT_STEP: Record<GiftObject["type"], Step> = {
  letter: "letter",
  photos: "photos",
  voice: "voice",
  coupons: "promises",
  ticket: "present",
  musicbox: "wrapping",
};

interface SendStepProps {
  draft: Draft;
  uploading: number;
  onGo(step: Step): void;
  onSent(id: string, ownerKey: string | null): void;
}

/**
 * A safety net only: the page moves on when the packing says it is done
 * (lid, paper, ribbon and tag, about four seconds), or the giver skips it.
 * This catches an animation that never finishes, such as one in a tab that
 * stopped drawing.
 */
const PACK_LIMIT_MS = 15000;

export function SendStep({ draft, uploading, onGo, onSent }: SendStepProps) {
  const [saving, setSaving] = useState(false);
  // The gift being packed on the table while it saves; null when not packing.
  const [packing, setPacking] = useState<Gift | null>(null);
  const packed = useRef<(() => void) | null>(null);
  const reduce = useReducedMotion() ?? false;
  const [problem, setProblem] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const built = useMemo(() => buildGift(draft), [draft]);
  const to = draft.to.trim() || "them";
  const empty = built.gift.objects.length === 0;
  const fix = firstProblemStep(draft);
  const opens = parseLocalTime(draft.openAt);

  useEffect(() => () => controller.current?.abort(), []);

  // The final action sits in the bottom bar, where Next is on every other step.
  const [bar, setBar] = useState<HTMLElement | null>(null);
  useEffect(() => setBar(document.getElementById(BAR_END)), []);

  async function wrap() {
    if (fix && fix !== "send") {
      onGo(fix);
      return;
    }
    const ready = readyGift(draft);
    if (!ready) {
      setProblem(SAVE_PROBLEM.refused);
      return;
    }
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    setSaving(true);
    setProblem(null);
    // The save starts at once; the packing covers the wait. The page moves on
    // when both are done: the whole packing plays, unless it is skipped.
    // Skipped with reduced motion, and not waited for in a tab out of sight.
    let wrapped: Promise<void> = Promise.resolve();
    if (!reduce) {
      let away = () => {};
      wrapped = new Promise<void>((resolve) => {
        packed.current = resolve;
        window.setTimeout(resolve, PACK_LIMIT_MS);
        // A tab put out of sight stops drawing, so the packing would never end there.
        away = () => {
          if (document.hidden) resolve();
        };
        document.addEventListener("visibilitychange", away);
      }).finally(() => document.removeEventListener("visibilitychange", away));
      setPacking(ready.gift);
    }
    const result = await saveGift(ready.gift, ready.answers, mine.signal);
    if (mine.signal.aborted) return;
    if (result.ok) {
      if (!document.hidden) await wrapped;
      if (mine.signal.aborted) return;
      onSent(result.id, result.ownerKey);
      return;
    }
    packed.current?.();
    setPacking(null);
    setSaving(false);
    setProblem(SAVE_PROBLEM[result.reason]);
  }

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-14">
      <div className="min-w-0">
        {empty ? (
          <div className="mk-empty" role="alert">
            <p className="font-display text-xl text-cream">The box is empty</p>
            <p className="mt-1 text-cream/75">Put at least one thing in it: a letter, photos, a voice note, promises or a ticket.</p>
            <button type="button" className="btn btn-quiet mt-4" onClick={() => onGo("letter")}>
              Write a letter
            </button>
          </div>
        ) : (
          <>
            <h2 className="font-display text-xl text-cream">In the box</h2>
            <p className="mt-1 text-cream/80">
              {capitalised(describeContents(built.gift.objects))}. {to === "them" ? "They pull" : `${to} pulls`} the ribbon and tears the paper to get to
              {built.gift.objects.length === 1 ? " it" : " them"}.
            </p>
            <ul className="mk-review">
              {built.gift.objects.map((object) => (
                <li key={object.id}>
                  <div className="mk-review-item" inert>
                    <GiftObjectView object={object} gift={built.gift} mode="preview" />
                  </div>
                  <button type="button" className="mk-action mk-action-plain" onClick={() => onGo(OBJECT_STEP[object.type])}>
                    Change<span className="sr-only">: {STEP_NAME[OBJECT_STEP[object.type]]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="min-w-0">
        <div className="flex justify-center">
          <MiniParcel wrapping={draft.wrapping} to={draft.to} from={draft.from} width="min(50vw, 12rem)" />
        </div>
        {(opens || draft.openLimit !== null) && (
          <div className="mt-6 grid gap-1.5 text-center text-[0.95rem] text-cream/80">
            {opens && (
              <p className="m-0">
                Stays shut until {opens.toLocaleString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}.
              </p>
            )}
            {draft.openLimit !== null && <p className="m-0">{openLimitLine(draft.openLimit)}</p>}
            <button type="button" className="mk-action mk-action-plain justify-self-center" onClick={() => onGo("wrapping")}>
              Change<span className="sr-only">: when and by whom it can be opened</span>
            </button>
          </div>
        )}

        <aside className="sheet mk-note mt-7" aria-labelledby="privacy-heading">
          <h2 id="privacy-heading" className="font-display text-lg">
            What happens to it
          </h2>
          <p className="mt-1.5 text-[0.95rem] leading-relaxed text-ink/80">
            {draft.usedAi
              ? "Your two names and the few words you wrote about them were sent to our AI provider, Anthropic, to write the draft. Nothing else was. "
              : "Nothing you wrote was sent to an AI. "}
            The words, photos and recording in the box are stored on Netlify, where this site is hosted, so the link works. They are
            deleted after {GIFT_LIMITS.keepDays} days, or sooner if you delete the gift yourself: this browser keeps the key to do that, under
            Gifts you've sent. {draft.openLimit === null ? "Anyone with the link can open it." : "Anyone with the link can see the wrapped parcel."}
          </p>
          <p className="mt-2 text-[0.95rem] leading-relaxed text-ink/80">
            {draft.to.trim() || "The person it is for"} can send reactions and notes back. Those appear on the gift's page for you, where
            anyone with the gift's link can see them.
          </p>
        </aside>

        {uploading > 0 && (
          <p className="mk-felt-error" role="status">
            {uploading === 1 ? "A photo is" : `${uploading} photos are`} still uploading. Wait for {uploading === 1 ? "it" : "them"} to finish
            before wrapping.
          </p>
        )}
        {fix && fix !== "send" && (
          <p className="mk-felt-error" role="alert">
            Something on the {STEP_NAME[fix].toLowerCase()} step needs fixing first.
          </p>
        )}
        {problem && (
          <p role="alert" className="mk-felt-error">
            {problem}
          </p>
        )}

        {packing &&
          createPortal(
            <Packing gift={packing} to={to} onSkip={() => packed.current?.()} />,
            document.body,
          )}

        {bar &&
          createPortal(
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void wrap()}
              disabled={saving || empty || uploading > 0}
              aria-busy={saving || undefined}
            >
              {saving ? "Wrapping it" : fix && fix !== "send" ? `Go to ${STEP_NAME[fix].toLowerCase()}` : problem ? "Try again" : "Wrap and get the link"}
            </button>,
            bar,
          )}
      </div>
    </div>
  );
}

/** The packing moment over the whole screen, with a way past it. */
function Packing({ gift, to, onSkip }: { gift: Gift; to: string; onSkip(): void }) {
  const skip = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    skip.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onSkip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);
  return (
    <div className="mk-packing scene" role="dialog" aria-modal="true" aria-labelledby="packing-title">
      <PackingTable gift={gift} onDone={onSkip} />
      <div className="mk-packing-words">
        <p id="packing-title" className="font-display" role="status">
          Wrapping it for {to}
        </p>
        <button ref={skip} type="button" className="btn btn-quiet" onClick={onSkip}>
          Skip
        </button>
      </div>
    </div>
  );
}
