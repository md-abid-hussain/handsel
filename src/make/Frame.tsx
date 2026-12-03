/** What every step shares: where you are, the heading, and the way back and on. */
import type { ReactNode } from "react";
import { STEPS, stepNumber, type Step } from "./draft";

/** Where a step without "Next" puts its final action, so it sits in the bar like Next does. */
export const BAR_END = "mk-bar-end";

/** Buttons that stay at the bottom of the screen while the page scrolls. */
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="mk-actionbar">
      <div className="mx-auto flex w-full max-w-[var(--page-wide)] items-center justify-between gap-3">{children}</div>
    </div>
  );
}

interface StepFrameProps {
  step: Step;
  title: string;
  lead?: ReactNode;
  /** Shown beside the count on steps that can be left empty. */
  optional?: boolean;
  children: ReactNode;
  onBack?: (() => void) | undefined;
  /** Left out on the last step, which has its own way to finish. */
  onNext?: (() => void) | undefined;
  nextLabel?: string;
  nextDisabled?: boolean;
  /** Which way the giver moved to get here, for the slight slide the step comes in with; none on arrival. */
  enter?: "forward" | "back" | undefined;
}

export function StepFrame({ step, title, lead, optional, children, onBack, onNext, nextLabel = "Next", nextDisabled, enter }: StepFrameProps) {
  const n = stepNumber(step);
  return (
    <section className="mk-step" data-step={step} aria-labelledby="make-heading">
      <p className="mk-step-count">
        Step {n} of {STEPS.length}
        {optional ? <span className="mk-step-optional">Optional</span> : null}
      </p>
      <div className="mk-step-track" aria-hidden="true">
        {STEPS.map((s, i) => (
          <span key={s} data-state={i + 1 < n ? "done" : i + 1 === n ? "now" : "ahead"} />
        ))}
      </div>
      {/* The bar below stays put while the step itself slides in. */}
      <div className="mk-step-body" data-enter={enter}>
        <h1 id="make-heading" tabIndex={-1} className="font-display text-[2rem] leading-[1.05] text-cream sm:text-[2.4rem]">
          {title}
        </h1>
        {lead && <p className="mt-2.5 max-w-[46ch] text-cream/80">{lead}</p>}
        <div className="mt-7">{children}</div>
      </div>
      <ActionBar>
        {onBack ? (
          <button type="button" className="btn btn-quiet" onClick={onBack}>
            Back
          </button>
        ) : (
          <span />
        )}
        {onNext ? (
          <button type="button" className="btn btn-primary" onClick={onNext} disabled={nextDisabled}>
            {nextLabel}
          </button>
        ) : (
          // The last step puts its own way to finish here (see BAR_END).
          <span id={BAR_END} className="contents" />
        )}
      </ActionBar>
    </section>
  );
}

/** What each step screen is given. */
export interface StepProps {
  errorFor(key: string): string | undefined;
  touch(key: string): void;
}
