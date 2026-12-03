/**
 * The optional help: a few words about the person on a notepad, and a
 * button that has the letter (or the promises) drafted from them. Nothing
 * is sent anywhere unless the button is pressed.
 */
import { useEffect, useRef, useState, type Dispatch } from "react";
import { GIFT_LIMITS } from "../../shared/gift";
import { ABOUT_EXAMPLES, DRAFT_ERROR } from "./copy";
import { draftsLeft, isDrafting, type Action, type Draft, type DraftTarget } from "./draft";
import { AutoTextarea, Count } from "./ui";
import { aboutError } from "./validate";

interface DraftAskProps {
  draft: Draft;
  dispatch: Dispatch<Action>;
  target: DraftTarget;
  /** What the button says before and after something is already there. */
  label: string;
  /** Set when a draft would replace words the giver wrote: they are told, and asked, before it runs. */
  replaces?: string | undefined;
  onDraft(target: DraftTarget): void;
  onStop(): void;
}

export function DraftAsk({ draft, dispatch, target, label, replaces, onDraft, onStop }: DraftAskProps) {
  const [asked, setAsked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const stop = useRef<HTMLButtonElement>(null);
  const replace = useRef<HTMLButtonElement>(null);
  const running = isDrafting(draft, target);
  const busyElsewhere = isDrafting(draft) && !running;
  const left = draftsLeft(draft);
  const problem = aboutError(draft.about);
  const failed = draft.drafting?.status === "error" && draft.drafting.target === target ? draft.drafting.error : null;
  const example = ABOUT_EXAMPLES[(draft.to.length + draft.from.length) % ABOUT_EXAMPLES.length] ?? "";

  function ask() {
    setAsked(true);
    if (problem) {
      document.getElementById(`about-${target}`)?.focus();
      return;
    }
    if (replaces && !confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    onDraft(target);
  }

  // The buttons here replace one another; keyboard focus follows to the one that is there now.
  const was = useRef({ running, confirming });
  useEffect(() => {
    const before = was.current;
    was.current = { running, confirming };
    if (running && !before.running) stop.current?.focus();
    else if (!running && before.running) (button.current?.disabled ? document.getElementById(`about-${target}`) : button.current)?.focus();
    else if (confirming && !before.confirming) replace.current?.focus();
    else if (!confirming && before.confirming && !running) button.current?.focus();
  }, [running, confirming, target]);

  return (
    <aside className="mk-ask" aria-labelledby={`ask-${target}-heading`}>
      <h2 id={`ask-${target}-heading`} className="font-display text-xl text-cream">
        {target === "letter" ? "Stuck for words?" : "Want a starting point?"}
      </h2>
      <p className="mt-1 max-w-[44ch] text-[0.95rem] text-cream/75">
        Say a little about {draft.to.trim() || "them"} and a first version is drafted for you to change. These words and your two names are
        sent to an outside AI writing service to make the draft; nothing is sent unless you press the button.
      </p>
      <div className="sheet mk-notepad mt-4">
        <div className="mk-notepad-gum" />
        <div className="px-5 pb-3 pt-4">
          <label htmlFor={`about-${target}`} className="mk-label">
            A few words about them
          </label>
          <AutoTextarea
            id={`about-${target}`}
            className="mk-notepad-input"
            rows={3}
            value={draft.about}
            maxLength={GIFT_LIMITS.about}
            placeholder={example}
            disabled={running}
            aria-invalid={asked && problem ? true : undefined}
            aria-describedby={`about-${target}-foot`}
            onChange={(value) => dispatch({ type: "text", field: "about", value })}
          />
          <div className="mk-field-foot" id={`about-${target}-foot`}>
            {asked && problem ? <p className="mk-error">{problem}</p> : <span />}
            <Count id={`about-${target}-count`} length={draft.about.length} max={GIFT_LIMITS.about} />
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {running ? (
          <span className="mk-busy" role="status">
            <span className="mk-busy-dot" aria-hidden="true" />
            {target === "letter" ? "Drafting the letter" : "Drafting promises"}
            <button ref={stop} type="button" className="mk-action" onClick={onStop}>
              Stop
            </button>
          </span>
        ) : confirming && replaces ? (
          <div className="mk-confirm" role="group" aria-label="Replace what you wrote?">
            <p role="status">{replaces}</p>
            <div className="flex flex-wrap gap-2.5">
              <button ref={replace} type="button" className="btn btn-quiet" onClick={ask}>
                Replace it
              </button>
              <button type="button" className="mk-action mk-action-plain" onClick={() => setConfirming(false)}>
                Keep mine
              </button>
            </div>
          </div>
        ) : (
          <button ref={button} type="button" className="btn btn-quiet" onClick={ask} disabled={left === 0 || busyElsewhere}>
            {label}
          </button>
        )}
        {!running && left === 0 && <p className="text-sm text-cream/70">You've used all the drafts for this box. You can still change every word.</p>}
      </div>
      {failed && (
        <div className="mk-felt-error" role="alert">
          <p>{DRAFT_ERROR[failed.code]}</p>
          <button type="button" className="mk-action mk-action-plain" onClick={() => dispatch({ type: "dismiss-draft" })}>
            Dismiss
          </button>
        </div>
      )}
    </aside>
  );
}
