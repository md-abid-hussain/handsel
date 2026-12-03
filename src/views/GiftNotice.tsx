import type { ReactNode } from "react";
import { GIFT_LIMITS } from "../../shared/gift";
import { navigate, paths } from "../lib/router";
import { Shell } from "../ui/Shell";

/** A short message on the empty table, for the moments before or instead of a gift. */
export function GiftNotice({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Shell>
      <div className="flex flex-1 flex-col items-center justify-center text-center" role="status">
        <h1 className="font-display text-[2rem] leading-tight">{title}</h1>
        {children && <div className="mt-3 max-w-[34ch] text-cream/80">{children}</div>}
        {action && <div className="mt-6">{action}</div>}
      </div>
    </Shell>
  );
}

export function GiftLoadingNotice() {
  return (
    <Shell>
      <div className="flex flex-1 flex-col items-center justify-center" aria-busy="true">
        <p className="font-display text-xl text-cream/70">Fetching the gift</p>
      </div>
    </Shell>
  );
}

/**
 * Who is reading a "no gift here" page decides what to tell them: the gift
 * link is in the recipient's hands, the sender's page in the sender's.
 */
export type NoGiftReader = "recipient" | "sender";

export function NoGiftNotice({ reader }: { reader: NoGiftReader }) {
  const days = GIFT_LIMITS.keepDays;
  if (reader === "sender") {
    return (
      <GiftNotice
        title="There's no gift at this address"
        action={
          <button type="button" className="btn btn-primary" onClick={() => navigate(paths.make)}>
            Make a gift
          </button>
        }
      >
        The address may be mistyped. Gifts are also cleared away after {days} days, along with anything that came
        back.
      </GiftNotice>
    );
  }
  return (
    <GiftNotice
      title="There's no gift at this address"
      action={
        <button type="button" className="btn btn-primary" onClick={() => navigate("/")}>
          Go to the start
        </button>
      }
    >
      The link may be mistyped, or the gift is more than {days} days old and has been cleared away. Ask whoever sent it
      to share the link again.
    </GiftNotice>
  );
}

/** The gift was here and its sender deleted it: said the same to whoever is looking. */
export function DeletedNotice() {
  return (
    <GiftNotice
      title="This gift was deleted by the person who sent it"
      action={
        <button type="button" className="btn btn-primary" onClick={() => navigate("/")}>
          Go to the start
        </button>
      }
    >
      Its letter, photos, voice note and everything sent back have gone with it.
    </GiftNotice>
  );
}

/** The reader of an address the app does not recognise, judged from the path: /w/ is the sender's page. */
export function readerOfPath(pathname: string): NoGiftReader {
  return /^\/w(\/|$)/.test(pathname) ? "sender" : "recipient";
}

export function LoadFailedNotice({ onRetry }: { onRetry(): void }) {
  return (
    <GiftNotice
      title="The gift didn't load"
      action={
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Try again
        </button>
      }
    >
      Check your connection, then try again.
    </GiftNotice>
  );
}
