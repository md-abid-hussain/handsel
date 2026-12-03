import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Gift, GiftState } from "../../shared/gift";
import type { Phase } from "../../shared/protocol";
import { navigate, paths } from "../lib/router";
import { useRoom } from "../live";
import { sfx } from "../sound";
import { Fx, type FxHandle } from "../ui/Fx";
import { SharePanel } from "../ui/SharePanel";
import { Shell, TAP_AREA } from "../ui/Shell";
import { applyLive, applySync, describeEntry, initialActivity, isOpened, repliesToPlay, type Entry, type Reply } from "./activity";
import { GiftLoadingNotice, LoadFailedNotice, NoGiftNotice } from "./GiftNotice";
import { formatOpenAt, useGift } from "./useGift";

/**
 * The sender's page for a gift they made: the link to send, then everything
 * that happens to the gift. It fills in by itself while it is on screen.
 */
export function GiverView({ id }: { id: string }) {
  const { result, retry } = useGift(id);
  switch (result.kind) {
    case "loading":
      return <GiftLoadingNotice />;
    case "missing":
      return <NoGiftNotice reader="sender" />;
    case "failed":
      return <LoadFailedNotice onRetry={retry} />;
    case "locked":
      return <Following id={id} to={result.to} from={result.from} gift={null} state={null} openAt={result.openAt} />;
    case "gift":
      return <Following id={id} to={result.gift.to} from={result.gift.from} gift={result.gift} state={result.state} openAt={result.gift.openAt ?? null} />;
  }
}

interface FollowingProps {
  id: string;
  to: string;
  from: string;
  /** Null while time-locked: the server keeps the contents back until then. */
  gift: Gift | null;
  state: GiftState | null;
  openAt: string | null;
}

function headline(to: string, phase: Phase, opened: boolean): string {
  if (opened) return `${to} opened it`;
  if (phase === "tearing") return `${to} is opening it now`;
  return `${to} hasn't opened it yet`;
}

/**
 * Replies waiting when the page opens play one at a time, newest few only:
 * more than this and the page would be busy for too long before it settles.
 */
const MOST_ON_ARRIVAL = 5;
/** Before the first one, so the page has drawn and the eye has landed. */
const FIRST_DELAY_MS = 700;
/** From one reply's burst to the next. */
const GAP_MS = 1500;
/** How long a reply's line stays lit while its burst plays. */
const HIGHLIGHT_MS = 1700;

/** Which replies this browser has already shown, per gift. */
function seenStore(id: string) {
  const key = `tear-here:replies-seen:${id}`;
  return {
    read(): Set<string> {
      try {
        const list: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
        return new Set(Array.isArray(list) ? list.filter((k): k is string => typeof k === "string") : []);
      } catch {
        return new Set();
      }
    },
    write(seen: ReadonlySet<string>) {
      try {
        window.localStorage.setItem(key, JSON.stringify([...seen]));
      } catch {
        // Private mode or full: they may play again next time, nothing worse.
      }
    },
  };
}

/** Where on screen, as fractions, a reply's line is: its burst comes from there when it is in view. */
function burstPoint(key: string): [number, number] | undefined {
  const line = document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(key)}"]`);
  const r = line?.getBoundingClientRect();
  if (!r || r.bottom < 0 || r.top > window.innerHeight) return undefined;
  return [(r.left + r.width / 2) / window.innerWidth, (r.top + r.height / 2) / window.innerHeight];
}

function Following({ id, to, from, gift, state, openAt }: FollowingProps) {
  const fx = useRef<FxHandle>(null);
  const loadedState = useRef(state);
  const [activity, setActivity] = useState(() => initialActivity(state));
  const { room, status, error } = useRoom({ roomId: id, role: "watcher", name: from });

  // Replies (reactions and notes) play one at a time, each lighting up its
  // own line: the ones waiting when the page opens, then each as it comes.
  const store = useMemo(() => seenStore(id), [id]);
  const seen = useRef<Set<string>>(new Set());
  const queued = useRef(new Set<string>());
  const queue = useRef<Array<{ reply: Reply; live: boolean }>>([]);
  const playTimer = useRef(0);
  const lightTimer = useRef(0);
  const caughtUp = useRef(false);
  const [playing, setPlaying] = useState<string | null>(null);

  useEffect(() => {
    seen.current = store.read();
    return () => {
      window.clearTimeout(playTimer.current);
      window.clearTimeout(lightTimer.current);
      playTimer.current = 0;
    };
  }, [store]);

  const markSeen = useCallback(
    (replies: readonly Reply[]) => {
      for (const reply of replies) seen.current.add(reply.key);
      store.write(seen.current);
    },
    [store],
  );

  const playNext = useCallback(() => {
    const item = queue.current.shift();
    if (!item) {
      playTimer.current = 0;
      return;
    }
    const { reply, live } = item;
    queued.current.delete(reply.key);
    markSeen([reply]);
    setPlaying(reply.key);
    window.clearTimeout(lightTimer.current);
    lightTimer.current = window.setTimeout(() => setPlaying((now) => (now === reply.key ? null : now)), HIGHLIGHT_MS);
    const at = burstPoint(reply.key);
    fx.current?.burst(reply.kind === "reacted" ? reply.reaction : "heart", at?.[0], at?.[1]);
    // Sound only for what arrives while the page is open: the page cannot
    // play any before the first touch, and a queue of pops would be noise.
    if (live && reply.kind === "reacted") sfx.pop();
    playTimer.current = window.setTimeout(playNext, GAP_MS);
  }, [markSeen]);

  // A full log (opening the page, or a reconnect) may bring several unseen
  // replies: the newest few are played, the rest only marked as seen. After
  // that, each live one joins the queue and plays when its turn comes, at
  // once if nothing else is playing.
  useEffect(() => {
    const known = new Set([...seen.current, ...queued.current]);
    const arriving = caughtUp.current;
    const { play, skip } = repliesToPlay(activity.entries, known, arriving ? MOST_ON_ARRIVAL : Number.POSITIVE_INFINITY);
    caughtUp.current = false;
    if (skip.length) markSeen(skip);
    if (!play.length) return;
    for (const reply of play) {
      queued.current.add(reply.key);
      queue.current.push({ reply, live: !arriving });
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
      onReact: (_, kind) => setActivity((a) => applyLive(a, { k: "react", kind })),
      onNote: (_, text) => setActivity((a) => applyLive(a, { k: "note", text })),
    });
  }, [room]);

  const opened = isOpened(activity);
  const lockedUntil = openAt && new Date(openAt).getTime() > Date.now() ? openAt : null;
  const happenings = activity.entries;
  const link = useMemo(() => `${window.location.origin}${paths.open(id)}`, [id]);

  let detail: string;
  if (opened) detail = "Everything they do with it shows up here as it happens.";
  else if (activity.phase === "tearing") detail = "They've pulled the ribbon and are tearing the paper.";
  else if (lockedUntil) detail = `It stays wrapped until ${formatOpenAt(lockedUntil)}. You can send the link now.`;
  else detail = "Send them the link below. This page shows when they open it, and anything they send back.";

  return (
    <Shell>
      <Fx ref={fx} />
      <div className="flex w-full max-w-md flex-1 flex-col gap-5 pt-8 pb-10">
        <header aria-live="polite">
          <p className="text-sm text-cream/70">The gift you made for {to}</p>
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
            body={`Whoever has this link can open the gift, and can see this page too. Send it to ${to} however you like.`}
            copyLabel="Copy gift link"
            to={to}
            from={from}
            opensOn={lockedUntil ? formatOpenAt(lockedUntil) : null}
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
                <Happening key={entry.key} entry={entry} gift={gift} playing={entry.key === playing} />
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
                body={`It still opens the gift, with everything ${to} has done with it. Whoever has the link can see this page too.`}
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
      </div>
    </Shell>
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
