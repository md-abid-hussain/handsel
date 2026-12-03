/** The steps made of words: the names, the letter, the promises and the present. */
import { useEffect, useMemo, useRef, useState, type Dispatch } from "react";
import { GIFT_LIMITS } from "../../shared/gift";
import { signoffLines } from "../gift/objects/logic/paper";
import { InkUnderline, findPhrase } from "../ui/effects";
import { DraftAsk } from "./DraftAsk";
import type { StepProps } from "./Frame";
import { NameTag } from "./NameTag";
import { LiveParcel } from "./LiveParcel";
import { SidePreview } from "./preview";
import { PROMISES_TITLE, TICKET_MAX, buildGift, canAddTicket, isDrafting, newObjectId, type Action, type Draft, type DraftTarget, type TicketDraft } from "./draft";
import { Inked } from "./ink";
import { navigate, paths } from "../lib/router";
import { useSentGifts } from "./useSent";
import { CrossIcon, Field, PlusIcon } from "./ui";
import { pickedPhrase, type Picked } from "./validate";

interface Common extends StepProps {
  draft: Draft;
  dispatch: Dispatch<Action>;
}

interface Drafts {
  onDraft(target: DraftTarget): void;
  onStopDraft(): void;
}

/* ---------- 1. Who ---------- */

export function WhoStep({ draft, dispatch, errorFor, touch }: Common) {
  const sent = useSentGifts();
  return (
    <div className="mk-who">
      <div className="mk-who-tag">
        <NameTag
          idPrefix="who"
          to={draft.to}
          from={draft.from}
          onChange={(field, value) => dispatch({ type: "text", field, value })}
          onBlur={touch}
          errors={{ to: errorFor("to"), from: errorFor("from") }}
        />
        <p className="mt-6 max-w-[40ch] text-[0.95rem] text-cream/70">
          These go on the tag tied to the parcel, and the letter is signed with your name.
        </p>
        <p className="mk-who-sent">
          {sent.length > 0 ? "Looking for one you've already wrapped?" : "Sent gifts from another phone or computer?"}{" "}
          <a
            href={paths.sent}
            className="mk-link"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
              event.preventDefault();
              navigate(paths.sent);
            }}
          >
            Gifts you've sent
          </a>
        </p>
      </div>
      {/* The parcel, with the tag being written tied to it. After the fields on a phone. */}
      <div className="mk-who-parcel mk-live-parcel">
        <LiveParcel wrapping={draft.wrapping} to={draft.to} from={draft.from} fallbackWidth="clamp(11rem, 22vw, 17rem)" />
      </div>
    </div>
  );
}

/* ---------- 2. The letter ---------- */

export function LetterStep({ draft, dispatch, onDraft, onStopDraft }: Common & Drafts) {
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const writing = isDrafting(draft, "letter");
  const { letter } = draft;
  // The opened letter adds the giver's name under the sign-off unless the sign-off already has it. Show the same here.
  const from = draft.from.trim();
  const nameAdded = from !== "" && signoffLines(letter.signoff, from).includes(from) && letter.signoff.trim() !== from;
  const typed = letter.body.trim() !== "" && draft.letterBefore === null;

  // Follow the selection in the letter however it is made: mouse, keys, or a phone's handles.
  useEffect(() => {
    const read = () => {
      const field = document.getElementById("letter-body");
      if (!(field instanceof HTMLTextAreaElement) || document.activeElement !== field) return;
      const { selectionStart: start, selectionEnd: end } = field;
      setSelection((was) => (was.start === start && was.end === end ? was : { start, end }));
    };
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, []);

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-12">
      <div className="min-w-0">
        {writing ? (
          <article className="sheet mk-letter-sheet" data-lamplit aria-busy="true">
            {draft.drafting?.letter ? null : (
              // The first words take a few seconds to come; say so rather than show an empty page.
              <p className="mk-letter-wait">Reading what you wrote about {draft.to.trim() || "them"}…</p>
            )}
            <p className="mk-letter-text font-hand">
              <Inked text={draft.drafting?.letter ?? ""} shown={(draft.drafting?.letter ?? "").length} pen />
            </p>
          </article>
        ) : (
          <article className="sheet mk-letter-sheet" data-lamplit>
            <Field
              id="letter-body"
              label="The letter"
              hideLabel
              multiline
              rows={7}
              value={letter.body}
              max={GIFT_LIMITS.letterBody}
              onChange={(value) => dispatch({ type: "letter", field: "body", value })}
              inputClassName="mk-letter-input font-hand"
              placeholder={`Dear ${draft.to.trim() || "you"},`}
              onSelect={(start, end) => setSelection({ start, end })}
            />
            <Field
              id="letter-signoff"
              label="Sign-off"
              hideLabel
              value={letter.signoff}
              max={GIFT_LIMITS.letterSignoff}
              onChange={(value) => dispatch({ type: "letter", field: "signoff", value })}
              inputClassName="mk-signoff-input font-hand"
              placeholder="Sign-off (optional)"
              className="mt-1"
            />
            {nameAdded && (
              <p className="mk-signoff-name font-hand">
                <span className="sr-only">Signed with your name: </span>
                {from}
              </p>
            )}
            {letter.body.trim() && (
              <UnderlineControl
                body={letter.body}
                underline={letter.underline}
                picked={pickedPhrase(letter.body, selection.start, selection.end)}
                onSet={(phrase) => {
                  dispatch({ type: "set-underline", phrase });
                  setSelection({ start: 0, end: 0 });
                }}
              />
            )}
          </article>
        )}
        {draft.letterBefore && !writing && (
          <p className="mt-3 text-[0.95rem] text-cream/80">
            This is the draft.{" "}
            <button
              type="button"
              className="mk-link"
              onClick={() => {
                dispatch({ type: "undo-draft" });
                // This link goes away with the draft; focus goes to the letter it brought back.
                requestAnimationFrame(() => document.getElementById("letter-body")?.focus());
              }}
            >
              Put back what I wrote
            </button>
          </p>
        )}
      </div>
      <DraftAsk
        draft={draft}
        dispatch={dispatch}
        target="letter"
        label={draft.letterDrafted ? "Draft it again" : "Draft it for me"}
        replaces={typed ? "A draft will replace the letter you've written. You can put yours back afterwards." : undefined}
        onDraft={onDraft}
        onStop={onStopDraft}
      />
    </div>
  );
}

interface UnderlineControlProps {
  body: string;
  underline: string;
  picked: Picked;
  onSet(phrase: string | null): void;
}

/** Choosing a few words of the letter to underline by hand, and showing which are chosen. */
function UnderlineControl({ body, underline, picked, onSet }: UnderlineControlProps) {
  const sample = useRef<HTMLSpanElement>(null);
  const phrase = useRef<HTMLSpanElement>(null);
  const current = underline.trim();
  const stillThere = current ? findPhrase(body, current) !== null : false;

  let note: string;
  if (!picked.ok && picked.why === "long") note = `That's more than ${GIFT_LIMITS.letterUnderline} characters. Select fewer words.`;
  else if (!picked.ok && picked.why === "lines") note = "Select words from one paragraph.";
  else if (current && !stillThere) note = "Those words are no longer in the letter, so nothing will be underlined.";
  else if (current) note = "Underlined by hand when they unfold it.";
  else note = "Select a few words in the letter to underline them by hand.";

  return (
    <div className="mk-underline">
      {current && (
        <p className="mk-underline-sample font-hand" data-gone={!stillThere || undefined}>
          <span ref={sample} className="mk-underline-words">
            <span ref={phrase}>{current}</span>
            {stillThere && <InkUnderline key={current} of={phrase} within={sample} />}
          </span>
        </p>
      )}
      <p className="mk-hint" role="status">
        {note}
      </p>
      <div className="mk-underline-actions">
        <button
          type="button"
          className="btn mk-btn-line mk-btn-small"
          disabled={!picked.ok}
          // Keep the selection in the letter while the button is pressed.
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => picked.ok && onSet(picked.phrase)}
        >
          {current ? "Underline this instead" : "Underline this"}
        </button>
        {current && (
          <button
            type="button"
            className="mk-link mk-underline-clear"
            onClick={() => {
              onSet(null);
              // This link goes away with the underline; focus goes back to the letter.
              requestAnimationFrame(() => document.getElementById("letter-body")?.focus());
            }}
          >
            Clear the underline
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- 5. Promises ---------- */

export function PromisesStep({ draft, dispatch, errorFor, touch, onDraft, onStopDraft }: Common & Drafts) {
  const busy = isDrafting(draft);
  const canRemove = draft.promises.length > GIFT_LIMITS.promisesMin;
  const canAdd = draft.promises.length < GIFT_LIMITS.promisesMax;
  const listError = errorFor("promises");
  const anyWritten = draft.promises.some((p) => p.trim());
  const [focusId, setFocusId] = useState<string | null>(null);

  // Lines come and go under the keyboard; focus always lands on something that is still there.
  useEffect(() => {
    if (!focusId) return;
    (document.getElementById(focusId) ?? document.getElementById("promise-add"))?.focus();
    setFocusId(null);
  }, [focusId]);

  function addPromise() {
    dispatch({ type: "add-promise" });
    setFocusId(`promise-${draft.promises.length}`);
  }

  function removePromise(index: number) {
    dispatch({ type: "remove-promise", index });
    // The line that took its place, else the one before it.
    setFocusId(`promise-${Math.min(index, draft.promises.length - 2)}`);
  }

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-12">
      <div className="min-w-0">
        <article className="sheet mk-coupons-sheet" data-lamplit data-busy={busy || undefined} aria-busy={busy || undefined}>
          <div className="mk-coupons-head mk-on-dark">
            <Field
              id="promises-title"
              label="Heading for the promises"
              hideLabel
              value={draft.promisesTitle}
              max={GIFT_LIMITS.couponsTitle}
              onChange={(value) => dispatch({ type: "text", field: "promisesTitle", value })}
              onBlur={() => touch("promisesTitle")}
              error={errorFor("promisesTitle")}
              inputClassName="mk-coupons-title font-display"
              placeholder={PROMISES_TITLE}
              disabled={busy}
            />
          </div>
          <ul>
            {draft.promises.map((promise, i) => (
              <li key={i} className="mk-promise-row">
                <Field
                  id={`promise-${i}`}
                  label={`Promise ${i + 1}`}
                  hideLabel
                  value={promise}
                  max={GIFT_LIMITS.promise}
                  onChange={(value) => dispatch({ type: "promise", index: i, value })}
                  onBlur={() => touch("promises")}
                  error={i === 0 && !promise.trim() ? undefined : undefined}
                  multiline
                  singleLine
                  rows={1}
                  inputClassName="mk-promise-input font-hand"
                  placeholder={i === 0 ? "One breakfast in bed" : i === 1 ? "A whole afternoon, phones away" : "A promise"}
                  disabled={busy}
                  className="min-w-0 flex-1"
                />
                {canRemove && (
                  <button
                    type="button"
                    className="mk-icon-btn"
                    aria-label={`Remove promise ${i + 1}`}
                    disabled={busy}
                    onClick={() => removePromise(i)}
                  >
                    <CrossIcon />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {canAdd && (
            <button id="promise-add" type="button" className="mk-add-promise" disabled={busy} onClick={addPromise}>
              <PlusIcon /> Add a promise
            </button>
          )}
        </article>
        {listError && (
          <p className="mk-felt-error" role="alert" id="promises-error">
            {listError}
          </p>
        )}
        <p className="mt-4 max-w-[44ch] text-[0.95rem] text-cream/70">
          When they tear one off, you see it on the gift's page. Leave them all blank to send none.
        </p>
      </div>
      <DraftAsk
        draft={draft}
        dispatch={dispatch}
        target="promises"
        label={anyWritten ? "Draft new promises" : "Draft them for me"}
        replaces={anyWritten ? "A draft will replace the promises you've written." : undefined}
        onDraft={onDraft}
        onStop={onStopDraft}
      />
    </div>
  );
}

/* ---------- 6. The present ---------- */

/** Adds the missing https:// to something that is plainly a web address. */
function tidyLink(value: string): string {
  const v = value.trim();
  if (!v || /^https?:\/\//i.test(v)) return v;
  return /^[^\s/]+\.[^\s]{2,}/.test(v) ? `https://${v}` : v;
}

export function PresentStep({ draft, dispatch, errorFor, touch }: Common) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const { gift } = useMemo(() => buildGift(draft), [draft]);

  useEffect(() => {
    if (!focusId) return;
    (document.getElementById(focusId) ?? document.getElementById("ticket-add"))?.focus();
    setFocusId(null);
  }, [focusId]);

  function add() {
    const id = newObjectId();
    dispatch({ type: "add-ticket", id });
    setFocusId(`${id}-title`);
  }

  function remove(index: number) {
    const ticket = draft.tickets[index];
    if (!ticket) return;
    // Focus goes to the ticket that is left, else to the button that adds one.
    const neighbour = draft.tickets[index + 1] ?? draft.tickets[index - 1];
    dispatch({ type: "remove-ticket", id: ticket.id });
    setFocusId(neighbour ? `${neighbour.id}-title` : "ticket-add");
  }

  return (
    <div className="mk-media">
      <div className="mk-media-main flex max-w-[36rem] flex-col gap-8">
        {draft.tickets.map((ticket, i) => (
          <section key={ticket.id} aria-labelledby={`${ticket.id}-heading`}>
            <div className="mk-object-head">
              <h2 id={`${ticket.id}-heading`} className="font-display text-lg text-cream">
                {draft.tickets.length > 1 ? `Ticket ${i + 1}` : "Ticket"}
              </h2>
              <button
                type="button"
                className="mk-action mk-action-plain"
                aria-label={`Remove ticket ${i + 1}`}
                onClick={() => remove(i)}
              >
                Remove
              </button>
            </div>
            <TicketFields ticket={ticket} dispatch={dispatch} errorFor={errorFor} touch={touch} to={draft.to.trim() || "they"} />
          </section>
        ))}

        {canAddTicket(draft) && (
          <div className={draft.tickets.length > 0 ? "mk-add-ticket" : ""}>
            {draft.tickets.length === 0 && (
              <p className="max-w-[46ch] text-cream/80">
                A gift card, a subscription, a booking, concert seats: add a ticket with its code or link, and they find it in the box.
              </p>
            )}
            <button id="ticket-add" type="button" className="btn btn-quiet mt-3" onClick={add}>
              <PlusIcon /> {draft.tickets.length === 0 ? "Add a ticket" : "Add another ticket"}
            </button>
          </div>
        )}
      </div>
      <SidePreview
        to={draft.to.trim()}
        gift={gift}
        objects={gift.objects.filter((o) => o.type === "ticket")}
        blank={
          draft.tickets.length === 0
            ? "Add a ticket and it shows here as it will be in the box, with its code hidden until it is scratched or answered."
            : "Say what it is, and the ticket shows here as it will be in the box."
        }
      />
    </div>
  );
}

interface TicketFieldsProps extends StepProps {
  ticket: TicketDraft;
  dispatch: Dispatch<Action>;
  to: string;
}

function TicketFields({ ticket, dispatch, errorFor, touch, to }: TicketFieldsProps) {
  const id = ticket.id;
  const field = (name: keyof typeof TICKET_MAX) => ({
    id: `${id}-${name}`,
    value: ticket[name],
    max: TICKET_MAX[name],
    onChange: (value: string) => dispatch({ type: "ticket", id, field: name, value }),
    onBlur: () => touch(`${id}.${name}`),
    error: errorFor(`${id}.${name}`),
  });
  return (
    <article className="mk-ticket" data-lamplit>
      <div className="mk-ticket-body">
        <Field
          {...field("title")}
          label="What it is"
          multiline
          singleLine
          rows={1}
          inputClassName="mk-ticket-title font-display"
          placeholder="Two seats at the Saturday matinee"
        />
        <Field {...field("detail")} label="Details" multiline rows={2} placeholder="Row F, seats 11 and 12" className="mt-3" />
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field {...field("code")} label="Code" placeholder="A gift card or booking code" />
          <Field {...field("when")} label="When" placeholder="Saturday 12 December" />
        </div>
        <Field
          {...field("url")}
          label="Link"
          type="url"
          inputMode="url"
          placeholder="https://"
          className="mt-3"
          onBlur={() => {
            const tidy = tidyLink(ticket.url);
            if (tidy !== ticket.url) dispatch({ type: "ticket", id, field: "url", value: tidy });
            touch(`${id}.url`);
          }}
        />

        <fieldset className="mk-lock">
          <legend className="mk-label">How {to === "they" ? "they get" : `${to} gets`} at the code and link</legend>
          <label className="mk-radio">
            <input
              type="radio"
              name={`${id}-lock`}
              checked={ticket.lock === "scratch"}
              onChange={() => dispatch({ type: "ticket-lock", id, lock: "scratch" })}
            />
            <span>
              Scratch-off foil
              <small>They rub the foil away, like a scratch card.</small>
            </span>
          </label>
          <label className="mk-radio">
            <input
              type="radio"
              name={`${id}-lock`}
              checked={ticket.lock === "question"}
              onChange={() => dispatch({ type: "ticket-lock", id, lock: "question" })}
            />
            <span>
              A question only they can answer
              <small>Use this if the link might be seen by someone else.</small>
            </span>
          </label>
          {ticket.lock === "question" && (
            <div className="mt-3 grid gap-3">
              <Field {...field("question")} label="The question" placeholder="Where did we have our first coffee?" />
              <Field
                {...field("answer")}
                label="The answer"
                placeholder="One or two words"
                hint="Capitals, spaces and punctuation don't matter. It is kept apart from the gift and never shown."
              />
            </div>
          )}
        </fieldset>
      </div>
      <div className="mk-ticket-stub" aria-hidden="true">
        <span className="font-display">Admit one</span>
      </div>
    </article>
  );
}
