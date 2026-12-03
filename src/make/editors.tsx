/** Each thing in the box, laid out as itself and editable in place. */
import { useEffect, useRef, useState, type Dispatch } from "react";
import {
  GIFT_LIMITS,
  type CouponsObject,
  type LetterObject,
  type MusicBoxObject,
  type TicketObject,
} from "../../shared/gift";
import { InkUnderline, findPhrase } from "../ui/effects";
import { TEXT_LIMITS, type Action } from "./draft";
import { Inked } from "./ink";
import { CrossIcon, Field, PlusIcon } from "./ui";
import { pickedPhrase, type Picked } from "./validate";

export interface EditorProps<T> {
  object: T;
  dispatch: Dispatch<Action>;
  errorFor(key: string): string | undefined;
  touch(key: string): void;
  /** True while a fresh version of this is being made. */
  busy: boolean;
}

function editText(dispatch: Dispatch<Action>, id: string, field: string) {
  return (value: string) => dispatch({ type: "edit-text", id, field, value });
}

export function LetterEditor({
  object,
  dispatch,
  errorFor,
  touch,
  busy,
  rewriting,
}: EditorProps<LetterObject> & { rewriting: string }) {
  const id = object.id;
  const [selection, setSelection] = useState({ start: 0, end: 0 });

  // Follow the selection in the letter however it is made: mouse, keys, or a phone's handles.
  useEffect(() => {
    const read = () => {
      const field = document.getElementById(`${id}-body`);
      if (!(field instanceof HTMLTextAreaElement) || document.activeElement !== field) return;
      const { selectionStart: start, selectionEnd: end } = field;
      setSelection((was) => (was.start === start && was.end === end ? was : { start, end }));
    };
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, [id]);
  if (busy) {
    return (
      <article className="sheet mk-letter-sheet" data-lamplit aria-busy="true">
        <p className="mk-letter-text font-hand">
          <Inked text={rewriting} shown={rewriting.length} pen />
        </p>
      </article>
    );
  }
  const picked = pickedPhrase(object.body, selection.start, selection.end);
  return (
    <article className="sheet mk-letter-sheet" data-lamplit>
      <Field
        id={`${id}-body`}
        label="The letter"
        hideLabel
        multiline
        rows={8}
        value={object.body}
        max={GIFT_LIMITS.letterBody}
        onChange={editText(dispatch, id, "body")}
        onBlur={() => touch(`${id}.body`)}
        error={errorFor(`${id}.body`)}
        inputClassName="mk-letter-input font-hand"
        onSelect={(start, end) => setSelection({ start, end })}
      />
      <Field
        id={`${id}-signoff`}
        label="Sign-off"
        hideLabel
        value={object.signoff}
        max={GIFT_LIMITS.letterSignoff}
        onChange={editText(dispatch, id, "signoff")}
        onBlur={() => touch(`${id}.signoff`)}
        error={errorFor(`${id}.signoff`)}
        inputClassName="mk-signoff-input font-hand"
        placeholder="Love, me"
        className="mt-1"
      />
      <UnderlineControl
        body={object.body}
        underline={object.underline}
        picked={picked}
        onSet={(phrase) => {
          dispatch({ type: "set-underline", id, phrase });
          setSelection({ start: 0, end: 0 });
        }}
      />
    </article>
  );
}

interface UnderlineControlProps {
  body: string;
  underline: string | undefined;
  picked: Picked;
  onSet(phrase: string | null): void;
}

/** Choosing a few words of the letter to underline by hand, and showing which are chosen. */
function UnderlineControl({ body, underline, picked, onSet }: UnderlineControlProps) {
  const sample = useRef<HTMLSpanElement>(null);
  const phrase = useRef<HTMLSpanElement>(null);
  const current = underline?.trim() ?? "";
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
          <button type="button" className="mk-link mk-underline-clear" onClick={() => onSet(null)}>
            Clear the underline
          </button>
        )}
      </div>
    </div>
  );
}

export function CouponsEditor({ object, dispatch, errorFor, touch, busy }: EditorProps<CouponsObject>) {
  const id = object.id;
  const canRemove = object.promises.length > GIFT_LIMITS.promisesMin;
  const canAdd = object.promises.length < GIFT_LIMITS.promisesMax;
  return (
    <article className="sheet mk-coupons-sheet" data-lamplit data-busy={busy || undefined} aria-busy={busy || undefined}>
      <div className="mk-coupons-head mk-on-dark">
        <Field
          id={`${id}-title`}
          label="Heading for the promises"
          hideLabel
          value={object.title}
          max={GIFT_LIMITS.couponsTitle}
          onChange={editText(dispatch, id, "title")}
          onBlur={() => touch(`${id}.title`)}
          error={errorFor(`${id}.title`)}
          inputClassName="mk-coupons-title font-display"
          disabled={busy}
        />
      </div>
      <ul>
        {object.promises.map((promise, i) => (
          <li key={i} className="mk-promise-row">
            <Field
              id={`${id}-promise-${i}`}
              label={`Promise ${i + 1}`}
              hideLabel
              value={promise}
              max={GIFT_LIMITS.promise}
              onChange={(value) => dispatch({ type: "edit-promise", id, index: i, value })}
              onBlur={() => touch(`${id}.promises.${i}`)}
              error={errorFor(`${id}.promises.${i}`)}
              multiline
              singleLine
              rows={1}
              inputClassName="mk-promise-input font-hand"
              placeholder="A promise"
              disabled={busy}
              className="min-w-0 flex-1"
            />
            {canRemove && (
              <button
                type="button"
                className="mk-icon-btn"
                aria-label={`Remove promise ${i + 1}`}
                disabled={busy}
                onClick={() => dispatch({ type: "remove-promise", id, index: i })}
              >
                <CrossIcon />
              </button>
            )}
          </li>
        ))}
      </ul>
      {canAdd && (
        <button
          type="button"
          className="mk-add-promise"
          disabled={busy}
          onClick={() => dispatch({ type: "add-promise", id })}
        >
          <PlusIcon /> Add a promise
        </button>
      )}
    </article>
  );
}

function MusicBoxArt() {
  return (
    <svg viewBox="0 0 96 80" className="mk-musicbox-art" aria-hidden="true">
      <rect x="6" y="26" width="66" height="44" rx="4" fill="#B98B5E" />
      <rect x="6" y="26" width="66" height="10" rx="3" fill="#6F4E2E" />
      <rect x="14" y="44" width="50" height="16" rx="2" fill="#F5EBDD" opacity="0.9" />
      <g fill="#1C2A4A">
        <circle cx="22" cy="52" r="2" />
        <circle cx="30" cy="49" r="2" />
        <circle cx="38" cy="55" r="2" />
        <circle cx="46" cy="50" r="2" />
        <circle cx="55" cy="53" r="2" />
      </g>
      <path d="M72 48 H82 V30 H90" stroke="#EFA72B" strokeWidth="4" fill="none" strokeLinecap="round" />
      <circle cx="90" cy="30" r="5" fill="#EFA72B" />
    </svg>
  );
}

export function MusicBoxEditor({ object, dispatch, errorFor, touch, busy }: EditorProps<MusicBoxObject>) {
  const id = object.id;
  return (
    <article className="mk-musicbox mk-on-dark" aria-busy={busy || undefined}>
      <MusicBoxArt />
      <div className="min-w-0 flex-1">
        <Field
          id={`${id}-title`}
          label="Name on the lid"
          labelClassName="mk-label mk-label-dark"
          value={object.title}
          max={GIFT_LIMITS.musicBoxTitle}
          onChange={editText(dispatch, id, "title")}
          onBlur={() => touch(`${id}.title`)}
          error={errorFor(`${id}.title`)}
          inputClassName="mk-musicbox-input font-display"
          disabled={busy}
        />
        <p className="mt-1 text-sm text-cream/75">Plays the gift's tune again when they turn the handle.</p>
      </div>
    </article>
  );
}

/** Adds the missing https:// to something that is plainly a web address. */
function tidyLink(value: string): string {
  const v = value.trim();
  if (!v || /^https?:\/\//i.test(v)) return v;
  return /^[^\s/]+\.[^\s]{2,}/.test(v) ? `https://${v}` : v;
}

export function TicketEditor({ object, dispatch, errorFor, touch }: EditorProps<TicketObject>) {
  const id = object.id;
  const field = (name: keyof typeof TEXT_LIMITS.ticket) => ({
    id: `${id}-${name}`,
    value: object[name],
    max: TEXT_LIMITS.ticket[name],
    onChange: editText(dispatch, id, name),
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
            const tidy = tidyLink(object.url);
            if (tidy !== object.url) dispatch({ type: "edit-text", id, field: "url", value: tidy });
            touch(`${id}.url`);
          }}
        />
        <p className="mk-hint mt-2">Add a code, a link or both, so they can use it.</p>
      </div>
      <div className="mk-ticket-stub" aria-hidden="true">
        <span className="font-display">Admit one</span>
      </div>
    </article>
  );
}
