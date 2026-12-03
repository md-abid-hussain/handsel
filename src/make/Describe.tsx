/**
 * Step one: who the box is for, who it is from, and a few words about them,
 * written on a gift tag and a notepad.
 */
import { useEffect, useMemo, useState, type Dispatch } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { GIFT_LIMITS } from "../../shared/gift";
import { ABOUT_EXAMPLES } from "./copy";
import type { Action, Draft, Inputs } from "./draft";
import { AutoTextarea, Count, Field, focusFirstInvalid } from "./ui";
import { inputErrors } from "./validate";

interface NameTagProps {
  to: string;
  from: string;
  onChange(field: "to" | "from", value: string): void;
  errors: { to?: string | undefined; from?: string | undefined };
  onBlur?(field: "to" | "from"): void;
  idPrefix: string;
}

/** The gift tag: for whom, from whom. */
export function NameTag({ to, from, onChange, errors, onBlur, idPrefix }: NameTagProps) {
  return (
    <div className="mk-nametag mk-on-kraft">
      <Field
        id={`${idPrefix}-to`}
        label="For"
        value={to}
        max={GIFT_LIMITS.name}
        onChange={(v) => onChange("to", v)}
        onBlur={() => onBlur?.("to")}
        error={errors.to}
        className="mk-tagrow"
        labelClassName="mk-tag-label"
        inputClassName="mk-tag-input font-hand"
        placeholder="their name"
        autoComplete="off"
        enterKeyHint="next"
      />
      <Field
        id={`${idPrefix}-from`}
        label="From"
        value={from}
        max={GIFT_LIMITS.name}
        onChange={(v) => onChange("from", v)}
        onBlur={() => onBlur?.("from")}
        error={errors.from}
        className="mk-tagrow"
        labelClassName="mk-tag-label"
        inputClassName="mk-tag-input font-hand"
        placeholder="your name"
        autoComplete="given-name"
        enterKeyHint="next"
      />
    </div>
  );
}

/** Example descriptions that take turns in the empty notepad. */
function CyclingExamples() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % ABOUT_EXAMPLES.length), 4200);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="mk-placeholder font-hand" aria-hidden="true">
      <AnimatePresence mode="wait" initial={false}>
        <motion.p
          key={index}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.4, ease: [0.3, 0, 0.2, 1] }}
        >
          {ABOUT_EXAMPLES[index]}
        </motion.p>
      </AnimatePresence>
    </div>
  );
}

/** The words lift off the page and fade, as if taken away to be made into something. */
function Vanishing({ text, onDone }: { text: string; onDone(): void }) {
  const tokens = useMemo(() => text.split(/(\s+)/), [text]);
  const words = tokens.filter((t) => t.trim()).length;
  const step = Math.min(0.028, 0.6 / Math.max(1, words));
  // Runs once, on mount: the words are already on their way.
  useEffect(() => {
    const timer = window.setTimeout(onDone, (words * step + 0.55) * 1000);
    return () => window.clearTimeout(timer);
  }, []);
  let n = 0;
  return (
    <div className="mk-vanish font-hand" aria-hidden="true">
      {tokens.map((token, i) => {
        if (!token.trim()) return token;
        const delay = n++ * step;
        return (
          <motion.span
            key={i}
            className="inline-block"
            initial={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            animate={{ opacity: 0, y: -26, x: (i % 3) * 3 - 3, filter: "blur(5px)" }}
            transition={{ delay, duration: 0.5, ease: [0.4, 0, 0.6, 1] }}
          >
            {token}
          </motion.span>
        );
      })}
    </div>
  );
}

interface DescribeProps {
  draft: Draft;
  dispatch: Dispatch<Action>;
  onMake(inputs: Inputs): void;
  onBackToBox(): void;
  /** A box that was wrapped earlier in this visit. */
  lastSent: { id: string; to: string } | null;
  onOpenSent(id: string): void;
}

export function Describe({ draft, dispatch, onMake, onBackToBox, lastSent, onOpenSent }: DescribeProps) {
  const { inputs } = draft;
  const reduced = useReducedMotion();
  const errors = inputErrors(inputs);
  const [reveal, setReveal] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const [vanishing, setVanishing] = useState(false);
  const shown = (key: "to" | "from" | "about") => (reveal || touched.has(key) ? errors[key] : undefined);
  const touch = (key: string) => setTouched((t) => (t.has(key) ? t : new Set(t).add(key)));
  const hasBox = draft.gift !== null;

  function submit() {
    if (vanishing) return;
    if (Object.keys(errors).length > 0) {
      setReveal(true);
      requestAnimationFrame(() => focusFirstInvalid());
      return;
    }
    if (reduced) onMake(inputs);
    else setVanishing(true);
  }

  return (
    <section className="w-full max-w-[30rem] pb-12 pt-3" aria-labelledby="make-heading">
      {lastSent && !hasBox && (
        <div className="mk-slip mb-6">
          <p>Your box for {lastSent.to} is wrapped.</p>
          <button type="button" className="mk-link" onClick={() => onOpenSent(lastSent.id)}>
            See its page
          </button>
        </div>
      )}
      {hasBox && (
        <div className="mk-slip mb-6">
          <p>Your box for {draft.gift?.to} is still here.</p>
          <button type="button" className="mk-link" onClick={onBackToBox}>
            Back to the box
          </button>
        </div>
      )}

      <h1 id="make-heading" tabIndex={-1} className="font-display text-[2.1rem] leading-[1.05] text-cream sm:text-[2.6rem]">
        Make a box for someone
      </h1>
      <p className="mt-2.5 max-w-[38ch] text-cream/80">
        Say who it's for and a little about them. You'll watch the box being made, then change anything you like
        before you send it.
      </p>

      <form
        className="mt-7 flex flex-col gap-6"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <NameTag
          idPrefix="describe"
          to={inputs.to}
          from={inputs.from}
          onChange={(field, value) => dispatch({ type: "input", field, value })}
          onBlur={touch}
          errors={{ to: shown("to"), from: shown("from") }}
        />

        <div className="sheet mk-notepad">
          <div className="mk-notepad-gum" aria-hidden="true" />
          <div className="px-5 pb-4 pt-5 sm:px-6">
            <label htmlFor="describe-about" className="block text-[1.05rem] font-semibold">
              Tell me about them
            </label>
            <p id="describe-about-hint" className="mt-0.5 text-sm text-ink/65">
              A few things they love, a memory you share, what they're up to now.
            </p>
            <div className="relative mt-3">
              <AutoTextarea
                id="describe-about"
                className="mk-notepad-input font-hand"
                data-vanishing={vanishing || undefined}
                value={inputs.about}
                maxLength={GIFT_LIMITS.about}
                rows={5}
                readOnly={vanishing}
                aria-invalid={shown("about") ? true : undefined}
                aria-describedby={`describe-about-hint ${shown("about") ? "describe-about-error " : ""}describe-about-count`}
                onBlur={() => touch("about")}
                onChange={(value) => dispatch({ type: "input", field: "about", value })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    submit();
                  }
                }}
              />
              {!inputs.about && !vanishing && <CyclingExamples />}
              {vanishing && <Vanishing text={inputs.about} onDone={() => onMake(inputs)} />}
            </div>
            <div className="mk-field-foot">
              {shown("about") ? (
                <p id="describe-about-error" className="mk-error">
                  {shown("about")}
                </p>
              ) : (
                <span />
              )}
              <Count id="describe-about-count" length={inputs.about.length} max={GIFT_LIMITS.about} />
            </div>
          </div>
        </div>

        <div className="flex flex-col items-start gap-3">
          <button type="submit" className="btn btn-primary mk-btn-big" disabled={vanishing}>
            {hasBox ? "Make a new box" : "Make the box"}
          </button>
          {hasBox && <p className="text-sm text-cream/70">A new box replaces the one you have now.</p>}
          <p className="max-w-[44ch] text-sm text-cream/65">
            What you write here is sent to Anthropic, our AI provider, to write the gift.
          </p>
        </div>
      </form>
    </section>
  );
}
