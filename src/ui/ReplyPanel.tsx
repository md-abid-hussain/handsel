import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { GIFT_LIMITS } from "../../shared/gift";
import { LIMITS, REACTIONS, type Reaction } from "../../shared/protocol";
import { Unpacked } from "../parcel/ParcelStage";

export const REACTION_LABEL: Record<Reaction, string> = {
  confetti: "Confetti",
  heart: "Love",
  clap: "Bravo",
  wow: "Wow",
};

/** The reaction this browser chose for a gift, kept so a reload still shows it. */
function chosenStore(giftId: string) {
  const key = `tear-here:reaction:${giftId}`;
  return {
    read(): Reaction | null {
      try {
        const value = window.localStorage.getItem(key);
        return (REACTIONS as readonly string[]).includes(value ?? "") ? (value as Reaction) : null;
      } catch {
        return null;
      }
    },
    write(kind: Reaction) {
      try {
        window.localStorage.setItem(key, kind);
      } catch {
        // Private mode: it is remembered until the page closes.
      }
    },
  };
}

interface ReplyPanelProps {
  /** Who the reply goes to, as written on the tag. */
  to: string;
  /** The gift's id: the chosen reaction is remembered for it. */
  giftId: string;
  /**
   * A reaction pressed: always play it; `send` is false when it is already
   * the chosen one, so nothing new goes to the sender.
   */
  onReact(kind: Reaction, send: boolean): void;
  onNote(text: string): void;
  onGiftBack(): void;
  /** False on a device other than the one the gift was opened on: the server takes notes only from there. */
  canWrite?: boolean;
}

/** After opening: react, write a few words back, or wrap a gift in return. */
export function ReplyPanel({ to, giftId, onReact, onNote, onGiftBack, canWrite = true }: ReplyPanelProps) {
  const chosenKept = useMemo(() => chosenStore(giftId), [giftId]);
  // None until one is pressed; then the one pressed last, here and after a reload.
  const [chosen, setChosen] = useState<Reaction | null>(() => chosenKept.read());
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const [said, setSaid] = useState("");
  const saidTimer = useRef(0);
  const noteField = useRef<HTMLTextAreaElement>(null);
  const notesList = useRef<HTMLUListElement>(null);
  const left = LIMITS.maxNotesPerRoom - sent.length;

  useEffect(() => () => window.clearTimeout(saidTimer.current), []);

  /** A short line, also read out, so a reply never goes without a word. */
  function confirm(words: string) {
    window.clearTimeout(saidTimer.current);
    setSaid(words);
    saidTimer.current = window.setTimeout(() => setSaid(""), 3500);
  }

  function react(kind: Reaction) {
    const label = REACTION_LABEL[kind];
    if (kind === chosen) {
      onReact(kind, false);
      confirm(`${label} is already your reaction.`);
      return;
    }
    onReact(kind, true);
    confirm(chosen ? `${label} sent to ${to}, in place of ${REACTION_LABEL[chosen]}.` : `${label} sent to ${to}.`);
    setChosen(kind);
    chosenKept.write(kind);
  }

  function send(event: FormEvent) {
    event.preventDefault();
    const clean = text.trim();
    if (!clean || left <= 0) return;
    onNote(clean);
    setSent((notes) => [...notes, clean]);
    setText("");
    confirm(`Note sent to ${to}.`);
    // The Send button is now disabled (the box is empty): keep focus in the
    // form to write another, or on the notes once the last one is used.
    requestAnimationFrame(() => {
      if (left - 1 > 0) noteField.current?.focus();
      else notesList.current?.focus();
    });
  }

  return (
    <Unpacked>
      <section className="sheet px-5 py-6" aria-labelledby="reply-heading">
        <h2 id="reply-heading" className="font-display text-xl leading-tight">
          Send something back to {to}
        </h2>
        <p className="mt-1 text-sm opacity-70">
          Your reaction and notes go to {to}, on their page for this gift. They're kept with the gift and deleted with it
          after {GIFT_LIMITS.keepDays} days, and anyone who has this gift's link can see them.
        </p>

        <p id="reaction-label" className="mt-3 text-sm font-semibold">
          Your reaction
        </p>
        <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-labelledby="reaction-label">
          {REACTIONS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={kind === chosen}
              className={`btn min-h-11 px-4 py-1.5 text-sm focus-visible:outline-navy ${
                kind === chosen ? "bg-navy text-cream ring-2 ring-navy" : "ring-1 ring-ink/30 hover:bg-ink/5"
              }`}
              onClick={() => react(kind)}
            >
              {REACTION_LABEL[kind]}
            </button>
          ))}
        </div>

        {sent.length > 0 && (
          <ul ref={notesList} tabIndex={-1} className="mt-4 space-y-2 outline-none" aria-label="Notes you sent">
            {sent.map((note, index) => (
              <li key={index} className="rounded bg-ink/5 px-3 py-2 font-hand text-2xl leading-tight">
                {note}
              </li>
            ))}
          </ul>
        )}

        {!canWrite ? (
          <p className="mt-4 text-sm opacity-70">
            Notes can be written from the device this gift was first opened on. Reactions work from anywhere.
          </p>
        ) : left > 0 ? (
          <form onSubmit={send} className="mt-4">
            <label htmlFor="reply-note" className="block text-sm font-semibold">
              A few words
            </label>
            <textarea
              ref={noteField}
              id="reply-note"
              className="field mt-1.5 min-h-24 resize-none"
              value={text}
              maxLength={LIMITS.maxNoteLength}
              onChange={(event) => setText(event.target.value)}
              placeholder="Thank you. I love it."
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-sm opacity-60">{LIMITS.maxNoteLength - text.length} characters left</span>
              <button type="submit" className="btn btn-ink" disabled={!text.trim()}>
                Send note
              </button>
            </div>
          </form>
        ) : (
          <p className="mt-4 text-sm opacity-70">That's every note this gift can carry.</p>
        )}

        <p className="mt-3 min-h-5 text-sm font-semibold" role="status" aria-live="polite">
          {said}
        </p>

        <div className="mt-3 border-t border-dashed border-ink/25 pt-4">
          <p className="text-[0.95rem] opacity-80">Or answer in kind.</p>
          <button type="button" className="btn btn-primary mt-2" onClick={onGiftBack}>
            Wrap a gift back
          </button>
        </div>
      </section>
    </Unpacked>
  );
}
