import { useEffect, useRef, useState } from "react";
import { REACTIONS, type Phase, type Reaction, type RoomEvent } from "../../shared/protocol";
import { paths } from "../lib/router";
import { useRoom } from "../live";
import { sfx } from "../sound";
import { Fx, type FxHandle } from "../ui/Fx";
import { REACTION_LABEL } from "../ui/ReplyPanel";
import { SharePanel } from "../ui/SharePanel";
import { Shell } from "../ui/Shell";

interface Replies {
  reactions: Record<Reaction, number>;
  notes: string[];
}

const NONE: Replies = { reactions: { confetti: 0, heart: 0, clap: 0, wow: 0 }, notes: [] };

function fromLog(events: RoomEvent[]): Replies {
  const replies: Replies = { reactions: { ...NONE.reactions }, notes: [] };
  for (const event of events) {
    if (event.k === "react") replies.reactions[event.kind] += 1;
    if (event.k === "note") replies.notes.push(event.text);
  }
  return replies;
}

const HEADLINE: Record<Phase, string> = {
  wrapped: "Not opened yet",
  tearing: "Being opened right now",
  open: "Opened",
};

const DETAIL: Record<Phase, string> = {
  wrapped: "Send the link below to the person it's for. This page will show when they open it.",
  tearing: "They've pulled the ribbon and are tearing the paper.",
  open: "They've opened it. Anything they send back appears here.",
};

/**
 * The giver's page for a gift they sent: has it been opened, and what came
 * back. It fills in by itself if it is on screen when the recipient replies.
 */
export function GiverView({ id }: { id: string }) {
  const fx = useRef<FxHandle>(null);
  const [replies, setReplies] = useState<Replies>(NONE);
  const { room, status, phase } = useRoom({ roomId: id, role: "watcher", name: "Giver" });

  useEffect(() => {
    if (!room) return;
    return room.listen({
      onSync: (events) => setReplies(fromLog(events)),
      onReact(_, kind) {
        setReplies((r) => ({ ...r, reactions: { ...r.reactions, [kind]: r.reactions[kind] + 1 } }));
        fx.current?.burst(kind);
        sfx.pop();
      },
      onNote(_, text) {
        setReplies((r) => ({ ...r, notes: [...r.notes, text] }));
        fx.current?.burst("heart");
      },
    });
  }, [room]);

  const sentReactions = REACTIONS.filter((kind) => replies.reactions[kind] > 0);
  const nothingBack = sentReactions.length === 0 && replies.notes.length === 0;

  return (
    <Shell>
      <Fx ref={fx} />
      <div className="flex w-full max-w-md flex-1 flex-col gap-5 pt-10 pb-10">
        <header aria-live="polite">
          <p className="text-sm text-cream/70">The gift you sent</p>
          <h1 className="font-display text-[2.4rem] leading-[1.05]">{HEADLINE[phase]}</h1>
          <p className="mt-2 max-w-[38ch] text-cream/85">{DETAIL[phase]}</p>
          {status === "reconnecting" && <p className="mt-2 text-sm text-cream/70">Reconnecting to check for news.</p>}
        </header>

        {phase !== "open" && (
          <SharePanel
            url={`${window.location.origin}${paths.open(id)}`}
            title="The link to send"
            body="Whoever opens this link unwraps the gift. It can only be unwrapped once."
            copyLabel="Copy gift link"
          />
        )}

        {phase === "open" && (
          <section className="sheet px-5 py-6" aria-labelledby="back-heading">
            <h2 id="back-heading" className="font-display text-xl leading-tight">
              What came back
            </h2>
            {nothingBack ? (
              <p className="mt-2 text-[0.95rem] opacity-75">Nothing yet. Leave this page open, or look again later.</p>
            ) : (
              <>
                {sentReactions.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2" aria-label="Reactions">
                    {sentReactions.map((kind) => (
                      <li key={kind} className="rounded-full bg-marigold px-3.5 py-1 text-sm font-semibold">
                        {REACTION_LABEL[kind]}
                        {replies.reactions[kind] > 1 ? ` ×${replies.reactions[kind]}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
                <ul className="mt-4 space-y-3" aria-label="Notes">
                  {replies.notes.map((note, index) => (
                    <li key={index} className="rounded bg-ink/5 px-4 py-3 font-hand text-[1.7rem] leading-[1.15]">
                      {note}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
      </div>
    </Shell>
  );
}
