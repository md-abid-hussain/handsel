import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Gift, GiftState, Wrapping } from "../../shared/gift";
import type { Phase, Reaction, RoomEvent } from "../../shared/protocol";
import { lookOf } from "../gift/wrapping";
import { GiftContents, giftMelody } from "../gift/objects";
import { navigate, paths } from "../lib/router";
import { useRoom } from "../live";
import { Parcel3D as Parcel, type ParcelHandle, type Stage } from "../parcel3d/Parcel3D";
import { ParcelStage } from "../parcel/ParcelStage";
import type { ParcelScene } from "../parcel3d/scene";
import { musicBox, sfx } from "../sound";
import { useBackdrop } from "../ui/effects";
import { openingPalette } from "../ui/confetti";
import { Fx, type FxHandle } from "../ui/Fx";
import { ReplyPanel } from "../ui/ReplyPanel";
import { Shell } from "../ui/Shell";
import { DeletedNotice, GiftLoadingNotice, GiftNotice, LoadFailedNotice, NoGiftNotice } from "./GiftNotice";
import { describeInside } from "./inside";
import { opensWhen, useDeleted, useGift } from "./useGift";

const HINT: Record<Stage, string> = {
  ribbon: "Pull the ribbon",
  paper: "Now tear the paper",
  falling: "",
  lifting: "",
  contents: "",
};

/** The recipient's screen: load the gift, untie, tear, open, then send something back. */
export function OpenView({ id }: { id: string }) {
  const { result, retry } = useGift(id);
  const wrapping: Wrapping | null =
    result.kind === "gift" ? result.gift.wrapping : result.kind === "locked" || result.kind === "limitReached" ? result.wrapping : null;
  useBackdrop(wrapping?.backdrop ?? null);

  switch (result.kind) {
    case "loading":
      return <GiftLoadingNotice />;
    case "missing":
      return <NoGiftNotice reader="recipient" />;
    case "deleted":
      return <DeletedNotice />;
    case "failed":
      return <LoadFailedNotice onRetry={retry} />;
    case "locked":
      return <Locked openAt={result.openAt} to={result.to} from={result.from} wrapping={result.wrapping} onDue={retry} />;
    case "limitReached":
      return <Wrapped to={result.to} from={result.from} wrapping={result.wrapping} hint="Already opened">
        This gift has already been opened by as many people as {result.from} allowed, so it can't be opened here.
      </Wrapped>;
    case "gift":
      return <Opening id={id} gift={result.gift} state={result.state} />;
  }
}

/**
 * Starts a gift in return, addressed back to whoever sent this one. The make
 * flow is loaded only now, so the recipient's page does not carry it.
 */
function giftBack(gift: Gift) {
  void import("../make")
    .then((make) => make.startReplyGift({ to: gift.from, from: gift.to }))
    .catch(() => {
      // The make flow still opens, just with an empty tag.
    })
    .finally(() => navigate(paths.make));
}

/**
 * How far the lid has come away when the confetti is thrown: it has lifted
 * and is swinging back, so the mouth of the box is showing. Read from the
 * scene, not a clock, so a slow device keeps the two together.
 */
const CONFETTI_AT_LID = 0.36;
/** Without a 3D scene (the flat parcel), the same moment by the clock. */
const CONFETTI_DELAY_MS = 480;
/** Never later than this after the lid starts, whatever the scene says. */
const CONFETTI_LATEST_MS = 2000;

/**
 * Where the mouth of the box is on screen, and how wide it looks: from the
 * things still lying inside it, or else from the parcel's own frame.
 */
function boxMouth(scene: ParcelScene | null): { x: number; y: number; width: number } | null {
  const rects = (scene?.itemRects() ?? []).filter((r): r is NonNullable<typeof r> => r !== null && r.width > 0);
  if (rects.length) {
    const left = Math.min(...rects.map((r) => r.left));
    const right = Math.max(...rects.map((r) => r.left + r.width));
    const top = Math.min(...rects.map((r) => r.top));
    return { x: (left + right) / 2, y: top, width: right - left };
  }
  const frame = document.querySelector<HTMLElement>(".parcel-stage > div")?.getBoundingClientRect();
  if (!frame || frame.width === 0) return null;
  return { x: frame.left + frame.width / 2, y: frame.top + frame.height * 0.4, width: Math.min(frame.width * 0.45, 320) };
}

/** Once the things have settled, how far down the page more must be waiting for the cue to show. */
const MORE_BELOW_PX = 160;
const MORE_BELOW_AFTER_MS = 1600;

/**
 * After the box opens, a wide window shows the first things on the table and
 * nothing says more lies below: a small cue at the foot of the window, gone
 * at the first scroll.
 */
function MoreBelow({ open }: { open: boolean }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!open) return;
    const hide = () => {
      if (window.scrollY > 24) setShow(false);
    };
    const timer = window.setTimeout(() => {
      const below = document.documentElement.scrollHeight - (window.scrollY + window.innerHeight);
      if (below > MORE_BELOW_PX && window.scrollY <= 24) setShow(true);
    }, MORE_BELOW_AFTER_MS);
    window.addEventListener("scroll", hide, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", hide);
    };
  }, [open]);

  if (!show) return null;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <button
      type="button"
      className="btn fixed bottom-5 left-1/2 z-30 -translate-x-1/2 bg-cream/90 text-sm text-ink shadow-lg backdrop-blur-sm"
      onClick={() => {
        window.scrollBy({ top: window.innerHeight * 0.7, behavior: reduce ? "auto" : "smooth" });
        setShow(false);
      }}
    >
      More below
      <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 motion-safe:animate-bounce">
        <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Longest wait set as one timer; setTimeout cannot count further than about 24 days. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** The wrapped parcel on its own, not to be opened here, with a line under it saying why. */
function Wrapped({ to, from, wrapping, hint, children }: { to: string; from: string; wrapping: Wrapping; hint: string; children: ReactNode }) {
  const look = useMemo(() => lookOf(wrapping), [wrapping]);
  const tag = useMemo(() => ({ to, from }), [to, from]);
  return (
    <Shell>
      <ParcelStage stage="ribbon" hint={hint}>
        <Parcel paper={look.paper} ribbonColor={look.ribbonColor} tag={tag} interactive={false} />
      </ParcelStage>
      <p className="mb-8 max-w-[34ch] text-center text-cream/80">{children}</p>
    </Shell>
  );
}

/** A time-locked gift: the wrapped parcel, when it opens, and no way in before then. */
function Locked({ openAt, to, from, wrapping, onDue }: { openAt: string; to: string; from: string; wrapping: Wrapping; onDue(): void }) {
  // If the page is still open when the moment comes, fetch the gift again.
  useEffect(() => {
    const wait = new Date(openAt).getTime() - Date.now();
    if (!Number.isFinite(wait) || wait > MAX_TIMER_MS) return;
    const timer = window.setTimeout(onDue, Math.max(0, wait) + 1500);
    return () => window.clearTimeout(timer);
  }, [openAt, onDue]);

  return (
    <Wrapped to={to} from={from} wrapping={wrapping} hint={`This opens ${opensWhen(openAt)}`}>
      {from} chose when you can open it. Keep this link and come back then; it can't be opened before.
    </Wrapped>
  );
}

function Opening({ id, gift, state }: { id: string; gift: Gift; state: GiftState }) {
  const parcel = useRef<ParcelHandle>(null);
  // The 3D scene, once running: the things that rise out of it become the objects on the page.
  const scene = useRef<ParcelScene | null>(null);
  const fx = useRef<FxHandle>(null);
  const caughtUp = useRef(false);
  const [stage, setStage] = useState<Stage>("ribbon");
  const look = useMemo(() => lookOf(gift.wrapping), [gift.wrapping]);
  const tag = useMemo(() => ({ to: gift.to, from: gift.from }), [gift.to, gift.from]);

  // The tune that plays when the lid lifts.
  useEffect(() => {
    musicBox.setMelody(giftMelody(gift));
  }, [gift]);

  const { room, status, error, phase } = useRoom({ roomId: id, role: "opener", name: gift.to });
  const deleted = useDeleted(id, { status, error });
  const lastSync = useRef<{ events: RoomEvent[]; phase: Phase } | null>(null);
  const [syncs, setSyncs] = useState(0);
  // The server keeps the opener's seat for the first browser that opened the
  // gift. Anywhere else this page joins as a watcher: fine once the box is
  // open (the contents come with the gift), not while it is being unwrapped.
  // Until the room's log arrives the phase is unknown, so the parcel stays.
  const watching = error === "opener_taken";
  const elsewhere = error === "replaced" || (watching && syncs > 0 && phase !== "open");

  useEffect(() => {
    if (!room) return;
    return room.listen({
      onSync(events, phase) {
        lastSync.current = { events, phase };
        setSyncs((n) => n + 1);
      },
    });
  }, [room]);

  // Catch the parcel up once, on first load (a refresh, or coming back to an
  // opened gift). After that this device is the source of truth and must not
  // be rewound by a reconnect.
  useEffect(() => {
    const last = lastSync.current;
    if (!last || caughtUp.current || elsewhere || !parcel.current) return;
    caughtUp.current = true;
    parcel.current.sync(last.events, watching ? phase : last.phase);
  }, [syncs, elsewhere, watching, phase]);

  // When the box has just been opened here, focus has nowhere to be (the
  // controls that opened it are gone): put it on the first thing on the table,
  // without scrolling against the animation. Coming back to an opened gift
  // leaves focus where the page load put it.
  const lastStage = useRef<Stage>(stage);
  useEffect(() => {
    const before = lastStage.current;
    lastStage.current = stage;
    if (stage !== "contents" || (before !== "falling" && before !== "lifting")) return;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      document
        .querySelector<HTMLElement>(".parcel-contents .gobj-pick, .parcel-contents button")
        ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [stage]);

  // Confetti as the lid comes off, only when the box is opened here and now:
  // a page that catches up with an opened gift goes straight to the contents
  // and never passes through the lid lifting.
  const confettiWatch = useRef(0);
  useEffect(() => () => cancelAnimationFrame(confettiWatch.current), []);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (stage === "lifting") {
      cancelAnimationFrame(confettiWatch.current);
      const start = performance.now();
      const watch = () => {
        const live = scene.current;
        const waited = performance.now() - start;
        const due = live ? live.getPose().lid >= CONFETTI_AT_LID : reduce || waited >= CONFETTI_DELAY_MS;
        if (!due && waited < CONFETTI_LATEST_MS) {
          confettiWatch.current = requestAnimationFrame(watch);
          return;
        }
        const mouth = boxMouth(live);
        if (mouth) fx.current?.celebrate({ ...mouth, colors: openingPalette(look) });
      };
      watch();
    } else if (stage === "contents" && !reduce) {
      // The things are landing on the table: nothing may hang over them.
      fx.current?.settle(0.35);
    }
  }, [stage, look]);

  // A reaction is a choice: a new one is sent; the chosen one pressed again only plays.
  function react(kind: Reaction, send: boolean) {
    if (send) room?.sendReact(kind);
    fx.current?.burst(kind);
    sfx.pop();
  }

  // The sender deleted it while this page was open: the room closes for good.
  if (deleted) return <DeletedNotice />;

  if (elsewhere) {
    return (
      <GiftNotice
        title="This gift is open on another screen"
        action={
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        }
      >
        It can only be unwrapped in one place at a time. Close the other tab or device, then reload this page.
      </GiftNotice>
    );
  }

  return (
    <Shell>
      <Fx ref={fx} />
      <h1 className="sr-only">
        A gift for {gift.to}, from {gift.from}
      </h1>
      <p className="sr-only" aria-live="polite">
        {stage === "contents" ? `The box is open. Inside: ${describeInside(gift)}.` : ""}
      </p>
      <ParcelStage
        stage={stage}
        hint={HINT[stage]}
        parcel={parcel}
        scene={scene}
        contents={
          <>
            <GiftContents gift={gift} giftId={id} state={state} />
            <ReplyPanel
              giftId={id}
              to={gift.from}
              onReact={react}
              onNote={(text) => room?.sendNote(text)}
              onGiftBack={() => giftBack(gift)}
              canWrite={!watching}
            />
          </>
        }
      >
        <Parcel
          ref={parcel}
          paper={look.paper}
          ribbonColor={look.ribbonColor}
          tag={tag}
          interactive={!watching}
          gift={gift}
          keepContents
          onControl={(control) => {
            scene.current = control?.scene ?? null;
          }}
          onStage={setStage}
          onUntie={() => room?.sendPhase("tearing")}
          onOpen={() => room?.sendPhase("open")}
        />
      </ParcelStage>

      <MoreBelow open={stage === "contents"} />

      {status === "reconnecting" && (
        <p role="status" className="mb-3 rounded-full bg-black/30 px-4 py-1.5 text-sm">
          Reconnecting. Keep going, nothing is lost.
        </p>
      )}
    </Shell>
  );
}
