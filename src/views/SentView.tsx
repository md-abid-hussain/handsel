/**
 * Gifts you've sent: the gifts wrapped in this browser, each a tag that
 * leads back to its page. The list itself lives in this browser only (see
 * src/make/sent.ts); this page asks the server whether each gift has been
 * opened, says so when one has been cleared away, and deletes a gift for
 * good when its sender asks (with the key this browser kept for it).
 */
import "./sent.css";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { GIFT_LIMITS } from "../../shared/gift";
import { deleteGift, type DeleteOutcome } from "../gift/api";
import { navigate, paths } from "../lib/router";
import { forgetSent, localStore, writeSentList, type SentGift } from "../make/sent";
import { useSentGifts } from "../make/useSent";
import { forgetSenderCodeRemote, getSenderCode, pullSentList, readCode, setSenderCode, type FetchListResult } from "../make/senders";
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
  const keys = useRef(new Map<string, string>());
  keys.current = new Map(list.flatMap((g) => (g.key ? [[g.id, g.key] as const] : [])));

  useEffect(() => {
    const controller = new AbortController();
    const queue = ids.split(",").filter((id) => id && !answered.current.has(id));
    const work = async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        // As the gift's sender where this browser has the key: a limited gift gives up no place to this check.
        const status = await checkSent(id, { signal: controller.signal, ownerKey: keys.current.get(id) ?? null });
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
  const [wipeAsk, setWipeAsk] = useState(false);
  const [wiping, setWiping] = useState(false);
  const [wipeSaid, setWipeSaid] = useState<string | null>(null);
  const [codeForm, setCodeForm] = useState(false);
  // Bumped when the code is forgotten from here, so the code box starts afresh.
  const [codeTurn, setCodeTurn] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const wipeButton = useRef<HTMLButtonElement>(null);
  const hasCode = getSenderCode(localStore()) !== null;
  const [said, setSaid] = useState("");
  // Where keyboard focus goes once the list has re-rendered: a tag, the heading, or a button.
  const [focusTo, setFocusTo] = useState<(() => HTMLElement | null) | null>(null);

  useEffect(() => {
    if (!focusTo) return;
    (focusTo() ?? heading.current)?.focus();
    setFocusTo(null);
  }, [focusTo]);

  useEffect(() => {
    document.title = "Gifts you've sent · Handsel";
    return () => {
      document.title = "Handsel: a little something";
    };
  }, []);

  function remove(gift: SentGift, index: number, deleted = false) {
    const next = list[index + 1] ?? list[index - 1];
    forgetSent(localStore(), gift.id);
    const name = gift.to.trim() || "them";
    setSaid(deleted ? `The gift for ${name} is deleted.` : `The gift for ${name} is off the list.`);
    // Focus stays in the list: the tag that took its place, else the one before, else the heading.
    setFocusTo(() => () => (next ? document.getElementById(`sent-${next.id}`) : null));
  }

  /**
   * Deletes every gift this browser holds a key for, forgets the code here and
   * on the server, and empties the list. Anything that couldn't be deleted
   * stays in the list, to try again.
   */
  async function deleteEverything() {
    setWiping(true);
    setWipeSaid(null);
    const left: SentGift[] = [];
    for (const gift of list) {
      if (gift.key && (await deleteGift(gift.id, { ownerKey: gift.key })) !== "deleted") left.push(gift);
    }
    const code = getSenderCode(localStore());
    const codeGone = code ? await forgetSenderCodeRemote(code) : true;
    if (code && codeGone) setSenderCode(localStore(), null);
    writeSentList(localStore(), left);
    setWiping(false);
    setWipeAsk(false);
    setCodeTurn((n) => n + 1);
    const done = left.length === 0 && codeGone;
    const message = done
      ? "Everything is deleted."
      : `${left.length > 0 ? `${left.length === 1 ? "One gift" : `${left.length} gifts`} couldn't be deleted just now and ${left.length === 1 ? "is" : "are"} still listed. ` : ""}${codeGone ? "" : "Your code couldn't be forgotten just now. "}Try again in a moment.`;
    setWipeSaid(message);
    setSaid(message);
    setFocusTo(() => () => heading.current);
  }

  const count = list.length;
  const keyed = list.filter((g) => g.key).length;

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
              <p className="mt-1 max-w-[36ch] text-cream/75">
                Gifts you wrap show up here. Sent some on another phone or computer? Type your code.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button type="button" className="btn btn-primary" onClick={() => navigate(paths.make)}>
                  Make a gift
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => setCodeForm(true)}>
                  I have a code
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="sent-count" id="sent-count">
                {count === 1 ? "One gift" : `${count} gifts, newest first`}
              </p>
              <ul className="sent-list" aria-labelledby="sent-count">
                {list.map((gift, i) => (
                  <SentTag
                    key={gift.id}
                    gift={gift}
                    status={checked[gift.id]}
                    onRemove={() => remove(gift, i)}
                    onDeleted={() => remove(gift, i, true)}
                  />
                ))}
              </ul>
              <button type="button" className="btn btn-quiet sent-make" onClick={() => navigate(paths.make)}>
                Make another gift
              </button>
            </>
          )}
        </div>

        <footer className="sent-aside">
          <SenderCode key={codeTurn} formOpen={codeForm} onFormOpen={setCodeForm} offerForm={count > 0} />

          <div className="sent-privacy" role="note">
            <p>
              Kept in this browser and, under your code, on our server. Gifts are deleted after {GIFT_LIMITS.keepDays} days
              {count > 0 || hasCode ? ", or you can delete everything now." : "."}
            </p>
            {(count > 0 || hasCode) &&
              (wipeAsk ? (
                <div className="sent-confirm mt-3" role="group" aria-label="Delete everything?">
                  <p>
                    Delete {keyed === 1 ? "the gift" : keyed > 1 ? `all ${keyed} gifts` : "everything"} for good, with their photos, voice
                    notes and replies, and forget your code? This can't be undone.
                    {count > keyed ? " Older gifts without a key are only taken off this list." : ""}
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      className="btn sent-delete"
                      onClick={() => void deleteEverything()}
                      disabled={wiping}
                      aria-busy={wiping || undefined}
                    >
                      {wiping ? "Deleting" : "Delete everything"}
                    </button>
                    <button
                      ref={keep}
                      type="button"
                      className="sent-plain"
                      disabled={wiping}
                      onClick={() => {
                        setWipeAsk(false);
                        setFocusTo(() => () => wipeButton.current);
                      }}
                    >
                      Keep it
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  ref={wipeButton}
                  type="button"
                  className="sent-plain sent-wipe"
                  onClick={() => {
                    setWipeAsk(true);
                    setFocusTo(() => () => keep.current);
                  }}
                >
                  Delete everything now
                </button>
              ))}
            {wipeSaid && (
              <p className="sent-wipe-said" role="status">
                {wipeSaid}
              </p>
            )}
          </div>
        </footer>
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
      </div>
    </Shell>
  );
}

const PULL_PROBLEM: Record<Exclude<FetchListResult["kind"], "ok">, string> = {
  unknown: "That code isn't known. Check the four words and try again.",
  busy: "Too many tries. Wait a few minutes, then try again.",
  unavailable: "Codes can't be checked just now. Try again later.",
};

interface SenderCodeProps {
  formOpen: boolean;
  onFormOpen(open: boolean): void;
  /** False where the page already offers "I have a code" nearby (the empty list). */
  offerForm: boolean;
}

/**
 * This browser's code, which brings the list back on another phone or
 * computer, and the way to type one in. On arrival, a code already kept
 * here quietly brings in anything added to its list elsewhere.
 */
function SenderCode({ formOpen, onFormOpen, offerForm }: SenderCodeProps) {
  const [code, setCode] = useState(() => getSenderCode(localStore()));
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const kept = getSenderCode(localStore());
    if (kept) void pullSentList(localStore(), kept);
  }, []);

  useEffect(() => {
    if (formOpen) field.current?.focus();
  }, [formOpen]);

  async function bringBack(event: FormEvent) {
    event.preventDefault();
    const wanted = readCode(typed);
    if (!wanted) {
      setSaid({ ok: false, text: "A code is four words joined by hyphens, like maple-otter-lantern-quiet." });
      field.current?.focus();
      return;
    }
    setBusy(true);
    setSaid(null);
    const result = await pullSentList(localStore(), wanted);
    setBusy(false);
    if (result.kind !== "ok") {
      setSaid({ ok: false, text: PULL_PROBLEM[result.kind] });
      field.current?.focus();
      return;
    }
    setSenderCode(localStore(), wanted);
    setCode(wanted);
    setTyped("");
    onFormOpen(false);
    const n = result.gifts.length;
    setSaid({
      ok: true,
      text: `${n === 0 ? "No gifts were" : n === 1 ? "One gift was" : `${n} gifts were`} kept under that code. This browser uses it from now on.`,
    });
  }

  async function forget() {
    if (!code) return;
    setBusy(true);
    const done = await forgetSenderCodeRemote(code);
    setBusy(false);
    setForgetting(false);
    if (!done) {
      setSaid({ ok: false, text: "That didn't reach us, so the code is still kept. Try again in a moment." });
      return;
    }
    setSenderCode(localStore(), null);
    setCode(null);
    setSaid({ ok: true, text: "The code is forgotten, here and on our server. The gifts and this list stay as they are." });
  }

  return (
    <section className="sent-code" aria-labelledby="sent-code-heading">
      <h2 id="sent-code-heading" className="font-display text-lg text-cream">
        Your code
      </h2>
      {code ? (
        <>
          <p className="sent-code-words">{code}</p>
          <p className="sent-code-note">Type it on another phone or computer to see and delete these gifts there. Anyone with it can.</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-4">
            <button
              type="button"
              className="sent-plain"
              onClick={() => {
                void navigator.clipboard?.writeText(code).then(
                  () => setCopied(true),
                  () => setCopied(false),
                );
              }}
            >
              {copied ? "Copied" : "Copy the code"}
            </button>
            {!forgetting && (
              <button type="button" className="sent-plain" onClick={() => setForgetting(true)} disabled={busy}>
                Forget this code
              </button>
            )}
          </div>
          {forgetting && (
            <div className="sent-confirm mt-2" role="group" aria-label="Forget this code?">
              <p>Forget it here and on our server? The gifts stay, and this list stays in this browser.</p>
              <div className="flex flex-wrap gap-2.5">
                <button type="button" className="btn btn-quiet" onClick={() => void forget()} disabled={busy}>
                  Forget it
                </button>
                <button type="button" className="sent-plain" onClick={() => setForgetting(false)}>
                  Keep it
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="sent-code-note">Wrap a gift to get a code that brings this list to another phone or computer.</p>
      )}

      {formOpen ? (
        <form className="sent-code-form" onSubmit={(event) => void bringBack(event)}>
          <label htmlFor="sent-code-input" className="sent-code-label">
            {code ? "A different code" : "Your code"}
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              ref={field}
              id="sent-code-input"
              className="sent-code-input"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder="maple-otter-lantern-quiet"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={said && !said.ok ? "sent-code-said" : undefined}
              aria-invalid={said && !said.ok ? true : undefined}
            />
            <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>
              {busy ? "Looking" : "Bring back my gifts"}
            </button>
          </div>
        </form>
      ) : (
        (offerForm || code) && (
          <button type="button" className="sent-plain mt-1" onClick={() => onFormOpen(true)}>
            {code ? "I have a different code" : "I have a code"}
          </button>
        )
      )}
      {said && (
        <p
          id="sent-code-said"
          className={said.ok ? "sent-code-said" : "sent-code-said sent-code-said-bad"}
          role={said.ok ? "status" : "alert"}
        >
          {said.text}
        </p>
      )}
    </section>
  );
}

const DELETE_PROBLEM: Record<Exclude<DeleteOutcome, "deleted">, string> = {
  wrong_key: "The key kept in this browser doesn't match this gift, so it can't be deleted from here.",
  too_many_tries: "Too many tries just now. Wait a few minutes, then try again.",
  failed: "That didn't reach us. Check your connection and try again.",
};

interface SentTagProps {
  gift: SentGift;
  status: SentStatus | undefined;
  onRemove(): void;
  onDeleted(): void;
}

function SentTag({ gift, status, onRemove, onDeleted }: SentTagProps) {
  const name = gift.to.trim() || "Someone";
  const gone = status?.kind === "cleared";
  const page = paths.watch(gift.id);
  const detail = statusDetail(status);
  const canDelete = Boolean(gift.key) && !gone;
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const was = useRef(asking);

  // The question replaces the buttons and back again; focus follows to what is there now.
  useEffect(() => {
    if (asking && !was.current) keep.current?.focus();
    else if (!asking && was.current) deleteButton.current?.focus();
    was.current = asking;
  }, [asking]);

  async function remove() {
    if (!gift.key) return;
    setDeleting(true);
    setProblem(null);
    const result = await deleteGift(gift.id, { ownerKey: gift.key });
    setDeleting(false);
    if (result === "deleted") onDeleted();
    else setProblem(DELETE_PROBLEM[result]);
  }

  let actions: ReactNode;
  if (asking) {
    actions = null;
  } else {
    actions = (
      <div className="sent-actions">
        {canDelete && (
          <button ref={deleteButton} type="button" className="sent-action" onClick={() => setAsking(true)}>
            Delete this gift
          </button>
        )}
        <button type="button" className="sent-action" onClick={onRemove} aria-label={`Take the gift for ${name} off this list`}>
          Remove from list
        </button>
      </div>
    );
  }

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
        <span className="sent-tag-state">
          <span className="sent-dot" aria-hidden="true" />
          {statusLine(status)}
        </span>
        {detail && <span className="sent-tag-detail">{detail}</span>}
      </p>
      {actions}
      {asking && (
        <div className="sent-ask" role="group" aria-label={`Delete the gift for ${name}?`}>
          <p>
            Delete the gift for {name} for good? The gift, its photos and voice note, and everything that came back are deleted, and its
            link stops working. This can't be undone.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              className="btn sent-delete"
              onClick={() => void remove()}
              disabled={deleting}
              aria-busy={deleting || undefined}
            >
              {deleting ? "Deleting it" : "Delete it for good"}
            </button>
            <button
              ref={keep}
              type="button"
              className="sent-action"
              disabled={deleting}
              onClick={() => {
                setAsking(false);
                setProblem(null);
              }}
            >
              Keep it
            </button>
          </div>
          {problem && (
            <p className="sent-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
      )}
    </li>
  );
}
