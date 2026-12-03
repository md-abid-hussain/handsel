/** Small pieces shared by the make screens: fields with counts and errors, and icons. */
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";

interface FieldProps {
  id: string;
  label: string;
  hideLabel?: boolean;
  value: string;
  max: number;
  onChange(value: string): void;
  onBlur?(): void;
  error?: string | undefined;
  multiline?: boolean;
  /** With `multiline`: wraps like a textarea but takes no line breaks. */
  singleLine?: boolean;
  rows?: number;
  className?: string;
  labelClassName?: string;
  inputClassName?: string;
  placeholder?: string;
  disabled?: boolean;
  type?: "text" | "url";
  inputMode?: "text" | "url";
  autoComplete?: string;
  enterKeyHint?: "next" | "done";
  /** With `multiline`: called when the selected range of text changes. */
  onSelect?(start: number, end: number): void;
  /** Extra description, read with the field. */
  hint?: ReactNode;
  children?: ReactNode;
}

/** A text field with its label, a live count and, when needed, what to fix. */
export function Field({
  id,
  label,
  hideLabel = false,
  value,
  max,
  onChange,
  onBlur,
  error,
  multiline = false,
  singleLine = false,
  rows = 3,
  className = "",
  labelClassName = "mk-label",
  inputClassName = "",
  placeholder,
  disabled,
  type = "text",
  inputMode,
  autoComplete = "off",
  enterKeyHint,
  onSelect,
  hint,
  children,
}: FieldProps) {
  const errorId = `${id}-error`;
  const countId = `${id}-count`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errorId : null, hint ? hintId : null, countId].filter(Boolean).join(" ");
  const common = {
    id,
    value,
    maxLength: max,
    disabled,
    placeholder,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    onBlur,
    className: `mk-input ${inputClassName}`,
  } as const;

  return (
    <div className={`mk-field ${className}`}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : labelClassName}>
        {label}
      </label>
      {hint && (
        <p id={hintId} className="mk-hint">
          {hint}
        </p>
      )}
      {children}
      {multiline ? (
        <AutoTextarea
          {...common}
          rows={rows}
          onChange={singleLine ? (v) => onChange(v.replace(/\s*[\r\n]+\s*/g, " ")) : onChange}
          onKeyDown={singleLine ? (event) => event.key === "Enter" && event.preventDefault() : undefined}
          enterKeyHint={singleLine ? "done" : undefined}
          onSelect={onSelect ? (event) => onSelect(event.currentTarget.selectionStart, event.currentTarget.selectionEnd) : undefined}
        />
      ) : (
        <input
          {...common}
          type={type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          enterKeyHint={enterKeyHint}
          spellCheck={type === "url" ? false : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <div className="mk-field-foot">
        {error ? (
          <p id={errorId} className="mk-error">
            {error}
          </p>
        ) : (
          <span />
        )}
        <Count id={countId} length={value.length} max={max} />
      </div>
    </div>
  );
}

export function Count({ id, length, max }: { id: string; length: number; max: number }) {
  const near = length >= max * 0.8;
  return (
    <span id={id} className="mk-count" data-near={near || undefined}>
      <span className="sr-only">Characters used: </span>
      {length} / {max}
    </span>
  );
}

type TextareaProps = Omit<ComponentProps<"textarea">, "onChange"> & { onChange(value: string): void };

/** A textarea that grows with what is written in it. */
export function AutoTextarea({ onChange, value, ...rest }: TextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} value={value} onChange={(event) => onChange(event.target.value)} {...rest} />;
}

/** Moves focus to the first field that needs fixing. */
export function focusFirstInvalid(root: ParentNode = document) {
  const el = root.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!el) return false;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return true;
}

export function PlayIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M4 2.5 L13 8 L4 13.5 Z" fill="currentColor" />
    </svg>
  );
}

export function StopIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" />
    </svg>
  );
}

export function CrossIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M4 4 L12 12 M12 4 L4 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M8 3 V13 M3 8 H13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** A hand-drawn tick that draws itself. */
export function Tick({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path className="mk-tick-path" d="M4 13.5 C6.5 15 8 17 9.5 19.5 C12 13 15.5 8 20.5 4.5" fill="none" />
    </svg>
  );
}
