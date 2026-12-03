import { GIFT_LIMITS } from "../../shared/gift";
import { Field } from "./ui";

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
        enterKeyHint="done"
      />
    </div>
  );
}
