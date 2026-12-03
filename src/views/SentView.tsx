/**
 * Gifts you've sent: the gifts wrapped in this browser, each a tag that
 * leads back to its page. The list itself lives in this browser only (see
 * src/make/sent.ts); this page asks the server whether each gift has been
 * opened, and says so when one has been cleared away.
 */
import "./sent.css";
import { useEffect, useRef, useState } from "react";
import { GIFT_LIMITS } from "../../shared/gift";
import { navigate, paths } from "../lib/router";
import { clearSent, forgetSent, localStore, useSentGifts, type SentGift } from "../make/sent";
import { Shell } from "../ui/Shell";
import { formatOpenAt } from "./useGift";
import { checkSent, type SentStatus } from "./sentStatus";

/** How many gifts are checked at once. */
const AT_ONCE = 4;

type Checked = Record<string, SentStatus | undefined>;

/** Asks after every gift on the list, a few at a time; each answer shows as it arrives. */
function useStatuses(list: readonly SentGift[]): Checked {
  const [checked, setChecked] = useState<Checked>({});
  const answered = useRef(new Set<string>());
  const ids = list.map((g) => g.id).join(",");

  useEffect(() => {
    const controller = new AbortController();
    const queue = ids.split(",").filter((id) => id && !answered.current.has(id));
    const work = async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        const status = await checkSent(id, { signal: controller.signal });
        if (controller.signal.aborted) return;
        answered.current.add(id);
        setChecked((was) => ({ ...was, [id]: status }));
      }
    };
    void Promise.all(Array.from({ length: AT_ONCE }, work));
    return () => controller.abort();
  }, [ids]);

  return checked;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "today, 14:05", "yesterday, 09:12", "3 December", "3 December 2025". */
export function wrappedWhen(at: number, now = new Date()): string {
  const when = new Date(at);
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(when);
  if (sameDay(when, now)) return `today, ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(when, yesterday)) return `yesterday, ${time}`;
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };
  if (when.getFullYear() !== now.getFullYear()) options.year = "numeric";
  return new Intl.DateTimeFormat(undefined, options).format(when);
}

/** Where a gift stands, in a few words: "Opened", "Not opened yet". */
export function statusLine(status: SentStatus | undefined): string {
  if (!status) return "Checking";
  switch (status.kind) {
    case "opened":
      return "Opened";
    case "waiting":
      return "Not opened yet";
    case "locked":
      return "Not opened yet";
    case "cleared":
      return "Cleared away";
    case "unknown":
      return "Couldn't check just now";
  }
}

/** The line under it, when there is more to say: "A note and 6 reactions back". */
export function statusDetail(status: SentStatus | undefined): string | null {
  if (!status) return null;
  switch (status.kind) {
    case "opened": {
      const parts: string[] = [];
      if (status.notes > 0) parts.push(status.notes === 1 ? "a note" : `${status.notes} notes`);
      if (status.reactions > 0) parts.push(status.reactions === 1 ? "a reaction" : `${status.reactions} reactions`);
      if (parts.length === 0) return null;
      const said = `${parts.join(" and ")} back`;
      return said.charAt(0).toUpperCase() + said.slice(1);
    }
    case "locked":
      return `It can be opened from ${formatOpenAt(status.openAt)}`;
    case "cleared":
      return `Gifts are kept for ${GIFT_LIMITS.keepDays} days`;
    default:
      return null;
  }
}

export function SentView() {
  const list = useSentGifts();
  const checked = useStatuses(list);
  const [confirming, setConfirming] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  const [said, setSaid] = useState("");
  // Where keyboard focus goes once the list has re-rendered: a tag, the heading, or a button.
  const [focusTo, setFocusTo] = useState<(() => HTMLElement | null) | null>(null);

  useEffect(() => {
    if (!focusTo) return;
    (focusTo() ?? heading.current)?.focus();
    setFocusTo(null);
  }, [focusTo]);

  useEffect(() => {
    document.title = "Gifts you've sent · Tear Here";
    return () => {
      document.title = "Tear Here";
    };
  }, []);


  function remove(gift: SentGift, index: number) {
    const next = list[index + 1] ?? list[index - 1];
    forgetSent(localStore(), gift.id);
    setSaid(`${gift.to || "That gift"} removed from the list.`);
    // Focus stays in the list: the tag that took its place, else the one before, else the heading.
    setFocusTo(() => () => (next ? document.getElementById(`sent-${next.id}`) : null));
  }

  function clearAll() {
    clearSent(localStore());
    setConfirming(false);
    setSaid("The list is cleared.");
    setFocusTo(() => () => heading.current);
  }

  const count = list.length;

  return (
    <Shell>
      <div className="sent-page">
        <header className="sent-intro">
          <h1 ref={heading} tabIndex={-1} className="font-display text-[2rem] leading-[1.05] text-cream sm:text-[2.4rem]">
            Gifts you've sent
          </h1>
          <p className="mt-2.5 max-w-[40ch] text-cream/80">
            A way back to each gift you've wrapped in this browser: whether it has been opened, and what came back.
          </p>
        </header>

        <div className="sent-body">
          {count === 0 ? (
            <div className="sent-empty">
              <div className="sent-empty-tag" aria-hidden="true">
                <svg viewBox="0 0 272 104">
                  <path
                    d="M42 3 H268 V101 H42 L4 52 Z"
                    fill="rgb(245 235 221 / 0.04)"
                    stroke="rgb(245 235 221 / 0.4)"
                    strokeWidth="2"
                    strokeDasharray="7 6"
                    strokeLinejoin="round"
                  />
                  <circle cx="27" cy="52" r="7" fill="none" stroke="rgb(245 235 221 / 0.4)" strokeWidth="2" />
                </svg>
                <span className="font-hand">for …</span>
              </div>
              <p className="font-display text-xl text-cream">Nothing here yet</p>
              <p className="mt-1 max-w-[34ch] text-cream/75">When you wrap a gift in this browser, it shows up here.</p>
              <button type="button" className="btn btn-primary mt-5" onClick={() => navigate(paths.make)}>
                Make a gift
              </button>
            </div>
          ) : (
            <>
              <p className="sent-count" id="sent-count">
                {count === 1 ? "One gift" : `${count} gifts, newest first`}
              </p>
              <ul className="sent-list" aria-labelledby="sent-count">
                {list.map((gift, i) => (
                  <SentTag key={gift.id} gift={gift} status={checked[gift.id]} onRemove={() => remove(gift, i)} />
                ))}
              </ul>
              <button type="button" className="btn btn-quiet sent-make" onClick={() => navigate(paths.make)}>
                Make another gift
              </button>
            </>
          )}
        </div>

        <footer className="sent-aside">
          <div className="sent-privacy" role="note" aria-labelledby="sent-privacy-heading">
            <h2 id="sent-privacy-heading" className="font-display text-lg text-cream">
              Kept in this browser only
            </h2>
            <p>
              This list lives in this browser on this device, and nowhere else. Anyone who uses this browser can see it. It holds who each
              gift was for and when you wrapped it; to show whether a gift has been opened, this page asks our server about each one.
            </p>
            <p>Removing a gift from the list doesn't delete the gift or stop its link working.</p>
          </div>

          {count > 0 && (
            <div className="sent-clear">
              {confirming ? (
                <div className="sent-confirm" role="group" aria-label="Clear the whole list?">
                  <p role="status">
                    {count === 1 ? "Take this gift off the list?" : `Take all ${count} gifts off the list?`} The gifts and their links stay as they
                    are.
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    <button type="button" className="btn btn-quiet" onClick={clearAll}>
                      Clear the list
                    </button>
                    <button
                      ref={keep}
                      type="button"
                      className="sent-plain"
                      onClick={() => {
                        setConfirming(false);
                        setFocusTo(() => () => clearButton.current);
                      }}
                    >
                      Keep it
                    </button>
                  </div>
                </div>
              ) : (
                <button ref={clearButton} type="button" className="sent-plain" onClick={() => {
                    setConfirming(true);
                    setFocusTo(() => () => keep.current);
                  }}>
                  Clear the list
                </button>
              )}
            </div>
          )}
        </footer>
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
      </div>
    </Shell>
  );
}

function SentTag({ gift, status, onRemove }: { gift: SentGift; status: SentStatus | undefined; onRemove(): void }) {
  const name = gift.to.trim() || "Someone";
  const gone = status?.kind === "cleared";
  const page = paths.watch(gift.id);
  const detail = statusDetail(status);
  return (
    <li className="sent-tag" data-status={status?.kind ?? "checking"}>
      <div className="sent-tag-words">
        {gone ? (
          <p className="sent-tag-name" id={`sent-${gift.id}`} tabIndex={-1}>
            <span className="sent-tag-for">for</span> <span className="font-hand">{name}</span>
          </p>
        ) : (
          <a
            id={`sent-${gift.id}`}
            href={page}
            className="sent-tag-name sent-tag-link"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
              event.preventDefault();
              navigate(page);
            }}
          >
            <span className="sent-tag-for">for</span> <span className="font-hand">{name}</span>
          </a>
        )}
        <p className="sent-tag-when">Wrapped {wrappedWhen(gift.at)}</p>
      </div>
      <p className="sent-tag-status">
        <span className="sent-dot" aria-hidden="true" />
        <span>
          {statusLine(status)}
          {detail && <span className="sent-tag-detail">{detail}</span>}
        </span>
      </p>
      <button type="button" className="sent-remove" onClick={onRemove} aria-label={`Remove the gift for ${name} from this list`}>
        {gone ? "Remove from list" : "Remove"}
      </button>
    </li>
  );
}
