/** Step four: the wrapped parcel, what happens to their words, and the link. */
import { useEffect, useRef, useState } from "react";
import { GIFT_LIMITS, type Gift } from "../../shared/gift";
import { saveGift, type SaveResult } from "./api";
import { describeContents } from "./copy";
import { MiniParcel } from "./paper";
import { cleanGift } from "./validate";

const SAVE_PROBLEM: Record<Exclude<SaveResult, { ok: true }>["reason"], string> = {
  offline: "That didn't reach us. Check your connection and try again.",
  busy: "A lot of gifts are being wrapped right now. Try again in a minute.",
  refused: "Something in the box couldn't be saved. Go back and check each part, then try again.",
  server: "That didn't save. Try again in a moment.",
};

interface SendProps {
  gift: Gift;
  onBack(): void;
  onSent(id: string): void;
}

export function Send({ gift, onBack, onSent }: SendProps) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  async function wrap() {
    const clean = cleanGift(gift);
    if (!clean) {
      setProblem(SAVE_PROBLEM.refused);
      return;
    }
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    setSaving(true);
    setProblem(null);
    const result = await saveGift(clean, mine.signal);
    if (mine.signal.aborted) return;
    if (result.ok) {
      onSent(result.id);
      return;
    }
    setSaving(false);
    setProblem(SAVE_PROBLEM[result.reason]);
  }

  const to = gift.to.trim();

  return (
    <section className="flex w-full max-w-[30rem] flex-col pb-12 pt-3" aria-labelledby="make-heading">
      <h1 id="make-heading" tabIndex={-1} className="font-display text-[2.1rem] leading-[1.05] text-cream sm:text-[2.6rem]">
        Ready to wrap
      </h1>

      <div className="mt-8 flex justify-center">
        <MiniParcel wrapping={gift.wrapping} to={gift.to} from={gift.from} width="min(62vw, 15rem)" />
      </div>

      <p className="mt-10 text-[1.1rem] leading-relaxed text-cream/90">
        Inside: {describeContents(gift.objects)}. {to} pulls the ribbon and tears the paper to open it.
      </p>

      <aside className="sheet mk-note mt-6" aria-labelledby="privacy-heading">
        <h2 id="privacy-heading" className="font-display text-lg">
          What happens to your words
        </h2>
        <p className="mt-1.5 text-[0.95rem] leading-relaxed text-ink/80">
          What you wrote about {to || "them"} was sent to our AI provider, Anthropic, to write this gift. The gift is
          stored so the link works, and deleted after {GIFT_LIMITS.keepDays} days. Anyone with the link can open it.
        </p>
      </aside>

      {problem && (
        <p role="alert" className="mk-felt-error mt-6">
          {problem}
        </p>
      )}

      <div className="mt-7 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
        <button type="button" className="btn btn-primary mk-btn-big" onClick={wrap} disabled={saving} aria-busy={saving || undefined}>
          {saving ? "Wrapping it" : problem ? "Try again" : "Wrap and get the link"}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onBack} disabled={saving}>
          Back to the box
        </button>
      </div>
    </section>
  );
}
