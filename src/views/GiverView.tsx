import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GIFT_LIMITS, type Gift, type GiftState, type Wrapping } from "../../shared/gift";
import { canDelete, deleteGift, type DeleteOutcome } from "../gift/api";
import type { Phase } from "../../shared/protocol";
import { navigate, paths } from "../lib/router";
import { useRoom } from "../live";
import { openLimitLine } from "../make/copy";
import { forgetSent, localStore } from "../make/sent";
import { sfx } from "../sound";
import { useBackdrop } from "../ui/effects";
import { Fx, type FxHandle } from "../ui/Fx";
import { SharePanel } from "../ui/SharePanel";
import { Shell, TAP_AREA } from "../ui/Shell";
import {
  applyLive,
  applySync,
  describeEntry,
  initialActivity,
  isOpened,
  repliesToPlay,
  stepOf,
  stepsToPlay,
  type Entry,
  type Reply,
  type ReplyStep,
} from "./activity";
import { GiftLoadingNotice, GiftNotice, LoadFailedNotice, NoGiftNotice } from "./GiftNotice";
import { formatOpenAt, opensWhen, useDeleted, useGift } from "./useGift";

/**
 * The sender's page for a gift they made: the link to send, then everything
 * that happens to the gift. It fills in by itself while it is on screen.
 */
export function GiverView({ id }: { id: string }) {
  const { result, retry } = useGift(id);
  const [deleted, setDeleted] = useState(false);
  const wrapping: Wrapping | null =
    result.kind === "gift" ? result.gift.wrapping : result.kind === "locked" || result.kind === "limitReached" ? result.wrapping : null;
  // The table the gift was wrapped for, as on the recipient's page.
  useBackdrop(wrapping?.backdrop ?? null);

  if (deleted || result.kind === "deleted") return <Deleted />;
  const onDeleted = () => setDeleted(true);
  switch (result.kind) {
    case "loading":
      return <GiftLoadingNotice />;
    case "missing":
      return <NoGiftNotice reader="sender" />;
    case "failed":
      return <LoadFailedNotice onRetry={retry} />;
    case "locked":
      return <Following id={id} to={result.to} from={result.from} gift={null} state={null} openAt={result.openAt} onDeleted={onDeleted} />;
    case "limitReached":
      // Only on a browser without the gift's key: it cannot see inside, but can follow what happens.
      return <Following id={id} to={result.to} from={result.from} gift={null} state={null} openAt={null} openLimit={result.openLimit} onDeleted={onDeleted} />;
    case "gift":
      return (
        <Following
          id={id}
          to={result.gift.to}
          from={result.gift.from}
          gift={result.gift}
          state={result.state}
          openAt={result.gift.openAt ?? null}
          openLimit={result.gift.openLimit}
          onDeleted={onDeleted}
        />
      );
  }
}

/** After deleting: said once, plainly, with the way to the other gifts. */
function Deleted() {
  return (
    <GiftNotice
      title="Deleted"
      action={
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" className="btn btn-primary" onClick={() => navigate(paths.sent)}>
            Gifts you've sent
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => navigate(paths.make)}>
            Make a gift
          </button>
        </div>
      }
    >
      Everything in it is gone, and its link opens nothing now.
    </GiftNotice>
  );
}

interface FollowingProps {
  id: string;
  to: string;
  from: string;
  /** Null while time-locked: the server keeps the contents back until then. */
  gift: Gift | null;
  state: GiftState | null;
  openAt: string | null;
  /** How many browsers can open it, when the sender set a limit. */
  openLimit?: number;
  onDeleted(): void;
}

function limitLine(n: number): string {
  return n === 1 ? "Can be opened by one person" : `Can be opened by ${n} people`;
}

function headline(to: string, phase: Phase, opened: boolean): string {
  if (opened) return `${to} opened it`;
  if (phase === "tearing") return `${to} is opening it now`;
  return `${to} hasn't opened it yet`;
}

/**
 * Every time the page opens, the replies play again one person at a time, newest few people only:
 * more than this and the page would be busy for too long before it settles.
 */
const MOST_ON_ARRIVAL = 5;
/** Before the first one, so the page has drawn and the eye has landed. */
const FIRST_DELAY_MS = 700;
/** From one reply's burst to the next. */
const GAP_MS = 1500;
/** How long a reply's line stays lit while its burst plays. */
const HIGHLIGHT_MS = 1700;

/** Where on screen, as fractions, a reply's line is: its burst comes from there when it is in view. */
function burstPoint(key: string): [number, number] | undefined {
  const line = document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(key)}"]`);
  const r = line?.getBoundingClientRect();
  if (!r || r.bottom < 0 || r.top > window.innerHeight) return undefined;
  return [(r.left + r.width / 2) / window.innerWidth, (r.top + r.height / 2) / window.innerHeight];
}

function Following({ id, to, from, gift, state, openAt, openLimit, onDeleted }: FollowingProps) {
  const fx = useRef<FxHandle>(null);
  const loadedState = useRef(state);
  const [activity, setActivity] = useState(() => initialActivity(state));
  const { room, status, error } = useRoom({ roomId: id, role: "watcher", name: from });

  // Replies (reactions and notes) play one at a time, each lighting up its
  // own line: the newest few each time the page opens, then each as it
  // comes. What has played is remembered only while the page is open, so a
  // reconnect does not play them again but the next visit does.
  const seen = useRef<Set<string>>(new Set());
  const queued = useRef(new Set<string>());
  const queue = useRef<Array<{ step: ReplyStep; live: boolean }>>([]);
  const playTimer = useRef(0);
  const lightTimer = useRef(0);
  const caughtUp = useRef(false);
  // The lines lit now: one person's reply, which may be a reaction and notes together.
  const [playing, setPlaying] = useState<readonly string[]>([]);

  useEffect(
    () => () => {
      window.clearTimeout(playTimer.current);
      window.clearTimeout(lightTimer.current);
      playTimer.current = 0;
    },
    [],
  );

  const markSeen = useCallback((replies: readonly Reply[]) => {
    for (const reply of replies) seen.current.add(reply.key);
  }, []);

  const playNext = useCallback(() => {
    const item = queue.current.shift();
    if (!item) {
      playTimer.current = 0;
      return;
    }
    const { step, live } = item;
    const keys = step.entries.map((e) => e.key);
    for (const key of keys) queued.current.delete(key);
    markSeen(step.entries);
    setPlaying(keys);
    window.clearTimeout(lightTimer.current);
    lightTimer.current = window.setTimeout(() => setPlaying((now) => (now === keys ? [] : now)), HIGHLIGHT_MS);
    // One burst for one person's reply: their reaction's, from its line. A
    // note pops nothing of its own; it is lit alongside.
    if (step.reaction) {
      const line = step.entries.find((e) => e.kind === "reacted") ?? step.entries[0];
      const at = line ? burstPoint(line.key) : undefined;
      fx.current?.burst(step.reaction, at?.[0], at?.[1]);
      // Sound only for what arrives while the page is open: the page cannot
      // play any before the first touch, and a queue of pops would be noise.
      if (live) sfx.pop();
    }
    playTimer.current = window.setTimeout(playNext, GAP_MS);
  }, [markSeen]);

  // A full log (opening the page, or a reconnect) may bring several replies
  // not yet played here: each person's play as one step (their reaction pops,
  // their notes light with it), the newest few people only. After that, each
  // live one joins the queue and plays when its turn comes, at once if
  // nothing else is playing: a reaction pops, a note only lights.
  useEffect(() => {
    const known = new Set([...seen.current, ...queued.current]);
    const arriving = caughtUp.current;
    caughtUp.current = false;
    let steps: ReplyStep[];
    if (arriving) {
      const planned = stepsToPlay(activity.entries, known, MOST_ON_ARRIVAL);
      if (planned.skip.length) markSeen(planned.skip);
      steps = planned.steps;
    } else {
      steps = repliesToPlay(activity.entries, known, Number.POSITIVE_INFINITY).play.map(stepOf);
    }
    if (!steps.length) return;
    for (const step of steps) {
      for (const reply of step.entries) queued.current.add(reply.key);
      queue.current.push({ step, live: !arriving });
    }
    if (!playTimer.current) playTimer.current = window.setTimeout(playNext, arriving ? FIRST_DELAY_MS : 0);
  }, [activity, markSeen, playNext]);

  useEffect(() => {
    if (!room) return;
    return room.listen({
      onSync(events, phase) {
        caughtUp.current = true;
        setActivity(applySync(loadedState.current, events, phase));
      },
      onPhase: (phase) => setActivity((a) => applyLive(a, { k: "phase", phase })),
      onRedeem(objectId, index) {
        setActivity((a) => applyLive(a, { k: "redeem", objectId, index }));
        fx.current?.burst("confetti");
      },
      onUnlock(objectId) {
        setActivity((a) => applyLive(a, { k: "unlock", objectId }));
        fx.current?.burst("clap");
      },
      onReact: (by, kind) => setActivity((a) => applyLive(a, { k: "react", kind, by })),
      onNote: (by, text) => setActivity((a) => applyLive(a, { k: "note", text, by })),
    });
  }, [room]);

  // Deleted in another tab or on another device: the room closes for good.
  const deletedElsewhere = useDeleted(id, { status, error });
  useEffect(() => {
    if (deletedElsewhere) onDeleted();
  }, [deletedElsewhere, onDeleted]);

  const opened = isOpened(activity);
  const lockedUntil = openAt && new Date(openAt).getTime() > Date.now() ? openAt : null;
  const happenings = activity.entries;
  const link = useMemo(() => `${window.location.origin}${paths.open(id)}`, [id]);
  const shareBody = openLimit
    ? `${openLimitLine(openLimit)} Anyone with this link can see this page.`
    : "Anyone with this link can open the gift and see this page.";

  let detail: string;
  if (opened) detail = "Everything they do with it shows up here as it happens.";
  else if (activity.phase === "tearing") detail = "They've pulled the ribbon and are tearing the paper.";
  else if (lockedUntil) detail = `It stays wrapped until ${formatOpenAt(lockedUntil)}. You can send the link now.`;
  else detail = "Send them the link below. This page shows when they open it, and anything they send back.";

  return (
    <Shell>
      <Fx ref={fx} />
      <div className="flex w-full max-w-[var(--page-wide)] flex-1 flex-col gap-5 pt-8 pb-10 [&>*]:w-full [&>*]:max-w-[var(--page-read)]">
        <header aria-live="polite">
          <p className="text-sm text-cream/70">
            The gift you made for {to}
            {openLimit ? ` · ${limitLine(openLimit)}` : ""}
          </p>
          <h1 className="font-display text-[2.3rem] leading-[1.05]">{headline(to, activity.phase, opened)}</h1>
          <p className="mt-2 max-w-[38ch] text-cream/85">{detail}</p>
          {status === "reconnecting" && <p className="mt-2 text-sm text-cream/70">Reconnecting to check for news.</p>}
          {error === "replaced" && (
            <p className="mt-3 text-sm text-cream/85">
              This page stopped updating because the gift was opened in another tab of this browser.{" "}
              <button type="button" className={`${TAP_AREA} underline underline-offset-4`} onClick={() => window.location.reload()}>
                Reload to follow it again
              </button>
            </p>
          )}
        </header>

        {!opened && (
          <SharePanel
            url={link}
            title="The link to send"
            body={shareBody}
            copyLabel="Copy gift link"
            to={to}
            from={from}
            opensOn={lockedUntil ? opensWhen(lockedUntil) : null}
          />
        )}

        <section className="sheet px-5 py-6" aria-labelledby="happened-heading">
          <h2 id="happened-heading" className="font-display text-xl leading-tight">
            What has happened
          </h2>
          {happenings.length === 0 ? (
            <p className="mt-2 text-[0.95rem] opacity-75">Nothing yet. Leave this page open, or come back to this address later.</p>
          ) : (
            <ol className="-mx-2 mt-2 space-y-1" aria-label="What they did, in order">
              {happenings.map((entry) => (
                <Happening key={entry.key} entry={entry} gift={gift} playing={playing.includes(entry.key)} />
              ))}
            </ol>
          )}
        </section>

        {opened && (
          // Opened, the page is about what came back; the link stays in reach, folded away.
          <details className="group">
            <summary className="btn btn-quiet cursor-pointer list-none text-sm [&::-webkit-details-marker]:hidden">
              The link still works. Send it again
              <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 transition-transform group-open:rotate-180">
                <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </summary>
            <div className="mt-2">
              <SharePanel
                url={link}
                title="The link to the gift"
                body={shareBody}
                copyLabel="Copy gift link"
                to={to}
                from={from}
                again
              />
            </div>
          </details>
        )}

        <div>
          <button type="button" className="btn btn-quiet" onClick={() => navigate(paths.make)}>
            Make another gift
          </button>
        </div>

        {canDelete(id) && <DeleteGift id={id} to={to} onDeleted={onDeleted} />}
      </div>
    </Shell>
  );
}

const DELETE_TROUBLE: Record<Exclude<DeleteOutcome, "deleted">, string> = {
  wrong_key: "This browser's key for the gift didn't match, so nothing was deleted.",
  too_many_tries: "Too many tries just now. Wait a few minutes, then try again.",
  failed: "That didn't go through. Check your connection and try again.",
};

/**
 * A quiet way to take a gift back for good, only in the browser that made
 * it. One plain question first, saying what goes.
 */
function DeleteGift({ id, to, onDeleted }: { id: string; to: string; onDeleted(): void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState("");
  const keep = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);

  async function confirm() {
    setBusy(true);
    setTrouble("");
    const outcome = await deleteGift(id);
    setBusy(false);
    if (outcome === "deleted") {
      forgetSent(localStore(), id);
      onDeleted();
      return;
    }
    setTrouble(DELETE_TROUBLE[outcome]);
  }

  if (!asking) {
    return (
      <p className="mt-6 border-t border-cream/15 pt-4 text-sm text-cream/65">
        Kept for {GIFT_LIMITS.keepDays} days, or{" "}
        <button
          ref={opener}
          type="button"
          className={`${TAP_AREA} underline decoration-cream/35 underline-offset-4 hover:text-cream`}
          onClick={() => setAsking(true)}
        >
          delete everything now
        </button>
        .
      </p>
    );
  }

  return (
    <section className="sheet mt-6 px-5 py-5" role="alertdialog" aria-labelledby="delete-heading" aria-describedby="delete-body">
      <h2 id="delete-heading" className="font-display text-lg leading-tight">
        Delete this gift for good?
      </h2>
      <p id="delete-body" className="mt-1.5 text-[0.95rem] opacity-80">
        Its photos, voice note and every reply go too, for you and for {to}.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn bg-cranberry text-cream focus-visible:outline-navy" disabled={busy} onClick={confirm}>
          {busy ? "Deleting" : "Delete it"}
        </button>
        <button
          ref={keep}
          type="button"
          className="btn ring-1 ring-ink/30 focus-visible:outline-navy"
          disabled={busy}
          onClick={() => {
            setAsking(false);
            setTrouble("");
            requestAnimationFrame(() => opener.current?.focus());
          }}
        >
          Keep it
        </button>
      </div>
      <p className="mt-2 text-sm empty:mt-0" role="status" aria-live="polite">
        {trouble}
      </p>
    </section>
  );
}

function Happening({ entry, gift, playing }: { entry: Entry; gift: Gift | null; playing: boolean }) {
  const { line, quote } = describeEntry(entry, gift);
  return (
    <li
      data-entry={entry.key}
      // Lit while its own burst plays, so the burst reads as this one reply.
      className={`rounded-md px-2 py-1.5 transition-colors duration-500 motion-reduce:transition-none ${playing ? "bg-marigold/45" : "bg-transparent"}`}
    >
      <p className="text-[0.95rem] font-semibold">{line}</p>
      {quote &&
        (entry.kind === "unlocked" ? (
          <p className="font-display text-lg leading-snug">{quote}</p>
        ) : (
          <p className="font-hand text-[1.65rem] leading-[1.15]">{quote}</p>
        ))}
    </li>
  );
}
