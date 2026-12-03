import { useEffect, useMemo, useRef, useState } from "react";
import type { Gift, GiftState } from "../../shared/gift";
import { REACTIONS, type Phase } from "../../shared/protocol";
import { navigate, paths } from "../lib/router";
import { useRoom } from "../live";
import { sfx } from "../sound";
import { Fx, type FxHandle } from "../ui/Fx";
import { REACTION_LABEL } from "../ui/ReplyPanel";
import { SharePanel } from "../ui/SharePanel";
import { Shell, TAP_AREA } from "../ui/Shell";
import { applyLive, applySync, describeEntry, initialActivity, isOpened, type Entry } from "./activity";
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

function Following({ id, to, from, gift, state, openAt }: FollowingProps) {
  const fx = useRef<FxHandle>(null);
  const loadedState = useRef(state);
  const [activity, setActivity] = useState(() => initialActivity(state));
  const { room, status, error } = useRoom({ roomId: id, role: "watcher", name: from });

  useEffect(() => {
    if (!room) return;
    return room.listen({
      onSync: (events, phase) => setActivity(applySync(loadedState.current, events, phase)),
      onPhase: (phase) => setActivity((a) => applyLive(a, { k: "phase", phase })),
      onRedeem(objectId, index) {
        setActivity((a) => applyLive(a, { k: "redeem", objectId, index }));
        fx.current?.burst("confetti");
      },
      onUnlock(objectId) {
        setActivity((a) => applyLive(a, { k: "unlock", objectId }));
        fx.current?.burst("clap");
      },
      onReact(_, kind) {
        setActivity((a) => applyLive(a, { k: "react", kind }));
        fx.current?.burst(kind);
        sfx.pop();
      },
      onNote(_, text) {
        setActivity((a) => applyLive(a, { k: "note", text }));
        fx.current?.burst("heart");
      },
    });
  }, [room]);

  const opened = isOpened(activity);
  const lockedUntil = openAt && new Date(openAt).getTime() > Date.now() ? openAt : null;
  const reactions = REACTIONS.filter((kind) => activity.reactions[kind] > 0);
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
          {happenings.length === 0 && reactions.length === 0 ? (
            <p className="mt-2 text-[0.95rem] opacity-75">Nothing yet. Leave this page open, or come back to this address later.</p>
          ) : (
            <>
              <ol className="mt-3 space-y-3" aria-label="What they did, in order">
                {happenings.map((entry) => (
                  <Happening key={entry.key} entry={entry} gift={gift} />
                ))}
              </ol>
              {reactions.length > 0 && (
                <div className="mt-4 border-t border-dashed border-ink/25 pt-3">
                  <p className="text-sm font-semibold">Reactions</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {reactions.map((kind) => (
                      <li key={kind} className="rounded-full bg-marigold px-3.5 py-1 text-sm font-semibold">
                        {REACTION_LABEL[kind]}
                        {activity.reactions[kind] > 1 ? ` ×${activity.reactions[kind]}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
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

function Happening({ entry, gift }: { entry: Entry; gift: Gift | null }) {
  const { line, quote } = describeEntry(entry, gift);
  return (
    <li>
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
