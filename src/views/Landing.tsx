import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { giftMelody } from "../gift/objects";
import { SAMPLE_GIFT } from "../gift/sample";
import { lookOf } from "../gift/wrapping";
import { Inside, Reply, Uses, forgetSample } from "../landing/sections";
import { screenZoom } from "../landing/story";
import { useStory } from "../landing/useStory";
import "../landing/landing.css";
import { navigate, paths } from "../lib/router";
import { Parcel3D, type ParcelControl, type ParcelHandle, type Stage } from "../parcel3d/Parcel3D";
import { musicBox, toggleMuted, useMuted } from "../sound";
import { Logo } from "../ui/Logo";
import { TAP_AREA } from "../ui/Shell";
import { GIFT_LIMITS } from "../../shared/gift";

const HINT: Record<Stage, string> = {
  ribbon: "Or open this one: pull the ribbon.",
  paper: "Now tear the paper off with your finger.",
  falling: "",
  lifting: "",
  contents: "That's how it feels on their side. Scroll to see what's inside.",
};

const LOOK = lookOf(SAMPLE_GIFT.wrapping);
const TAG = { to: SAMPLE_GIFT.to, from: SAMPLE_GIFT.from };

function MakeButton({ className = "land-make", buttonRef }: { className?: string; buttonRef?: (el: HTMLButtonElement | null) => void }) {
  return (
    <button ref={buttonRef} type="button" className={`btn btn-primary ${className}`} onClick={() => navigate(paths.make)}>
      Make a gift
    </button>
  );
}

/** True while `el` is on screen below the fixed bar. */
function useInView(el: HTMLElement | null): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    if (!el) return;
    const observer = new IntersectionObserver((entries) => setInView(entries.some((e) => e.isIntersecting)), {
      rootMargin: "-56px 0px 0px 0px",
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return inView;
}

/**
 * The front page: one parcel on one table, carried through the whole story
 * by the scroll. At the top it is a real gift the visitor can open.
 */
export function Landing() {
  const parcel = useRef<ParcelHandle>(null);
  const control = useRef<ParcelControl | null>(null);
  const sections = useRef<Array<HTMLElement | null>>([]);
  const [stage, setStage] = useState<Stage>("ribbon");
  const [ready, setReady] = useState(false);
  const [live, setLive] = useState(true);
  const reduced = Boolean(useReducedMotion());
  const muted = useMuted();
  const [heroMake, setHeroMake] = useState<HTMLButtonElement | null>(null);
  const heroMakeShowing = useInView(heroMake);
  const [closeMake, setCloseMake] = useState<HTMLButtonElement | null>(null);
  const closeMakeShowing = useInView(closeMake);
  const [closeSeen, setCloseSeen] = useState(false);
  useEffect(() => setCloseSeen(Boolean(closeMake)), [closeMake]);
  // Before the objects first render: the sample's coupon and ticket play afresh on every visit.
  useState(forgetSample);

  useEffect(() => {
    musicBox.setMelody(giftMelody(SAMPLE_GIFT));
  }, []);

  const onControl = useCallback((c: ParcelControl | null) => {
    control.current = c;
    if (import.meta.env.DEV) (window as unknown as { __parcel?: unknown }).__parcel = c;
    setReady(c !== null);
  }, []);

  useStory({ control, sections, reduced, ready, onLive: setLive });

  // Untying moves the camera in over the top; on this page it stays back a
  // little, so the whole parcel and the tag sliding off stay in the picture.
  // (Called before the scene starts to untie, so its move uses this.)
  const onStage = useCallback((next: Stage) => {
    setStage(next);
    const scene = control.current?.scene;
    if (scene && next !== "ribbon") {
      const narrow = !window.matchMedia("(min-width: 900px)").matches;
      scene.setFrame(narrow ? 0 : 0.17, 0, narrow ? 1.12 : 1.32 * screenZoom("wide", window.innerWidth));
    }
  }, []);

  const at = (i: number) => (el: HTMLElement | null) => {
    sections.current[i] = el;
  };

  return (
    <div className="land" data-make-in-bar={(!heroMakeShowing && !(closeSeen && closeMakeShowing)) || undefined}>
      <div className="land-stage scene" data-live={live} aria-hidden={!live || undefined}>
        <Parcel3D
          ref={parcel}
          paper={LOOK.paper}
          ribbonColor={LOOK.ribbonColor}
          tag={TAG}
          interactive
          keepContents
          onStage={onStage}
          onControl={onControl}
        />
      </div>

      <header className="land-bar">
        <a
          href="/"
          className={`${TAP_AREA} block no-underline`}
          aria-current="page"
          onClick={(event) => {
            event.preventDefault();
            window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
          }}
        >
          {/* The tagline at every width: beside the name as in every other page's bar from tablet width, under it on a phone. */}
          <Logo size={30} tone="felt" tagline="beside" lively className="max-md:hidden" />
          <Logo size={34} tone="felt" tagline lively className="md:hidden" />
        </a>
        <div className="land-bar-end">
          {/* Once the hero's own button has gone by, a small one waits up here. */}
          <MakeButton className="land-bar-make" />
          <button
            type="button"
            onClick={toggleMuted}
            aria-pressed={muted}
            className="land-bar-sound rounded-full px-3 py-1.5 text-sm font-medium text-cream/85 ring-1 ring-cream/30 hover:text-cream"
          >
            {muted ? "Sound off" : "Sound on"}
          </button>
        </div>
      </header>

      <main className="land-story">
        <section ref={at(0)} className="land-beat land-hero" aria-labelledby="hero-title">
          <div className="land-hero-words">
            <h1 id="hero-title" className="font-display">
              Send a present they get to tear open
            </h1>
            <p>
              Pack a small box with a letter, photos, your voice, a few promises and the real gift. Send it as one link.
              It arrives on their screen wrapped and tied, and they open it with their own hands.
            </p>
            <div className="land-hero-actions">
              <MakeButton buttonRef={setHeroMake} />
              <p className="land-hint" aria-live="polite">
                {HINT[stage]}
              </p>
            </div>
            {stage === "ribbon" || stage === "paper" ? (
              <button type="button" className="land-skip" onClick={() => parcel.current?.autoOpen()}>
                Open it for me
              </button>
            ) : null}
          </div>
        </section>

        <section ref={at(1)} className="land-beat land-inside" aria-labelledby="inside-title">
          <Inside titleId="inside-title" reduced={reduced} />
        </section>

        <section ref={at(2)} className="land-beat" data-side="left" aria-labelledby="packed-title">
          <article className="sheet land-note" style={{ rotate: "-1.2deg" }}>
            <h2 id="packed-title" className="font-display">
              Packed, wrapped, tied
            </h2>
            <p>
              When it's all there, everything goes in the box and the lid goes on. You pick the paper and the ribbon, and a
              tune that plays when they lift the lid. You can also keep it shut until a date, so it opens on the birthday
              and not before.
            </p>
          </article>
        </section>

        <section ref={at(3)} className="land-beat" data-side="right" aria-labelledby="link-title">
          <article className="land-label">
            <span className="land-label-hole" aria-hidden />
            <h2 id="link-title" className="font-display">
              One link to send
            </h2>
            <p className="land-link" aria-label="A gift's link looks like this">
              {window.location.host}/g/7kqm3xwp2d
            </p>
            <p>
              Send it the way you usually talk to them: a message, an email, a QR code inside a card. There is nothing for
              them to install and no account to make.
            </p>
          </article>
        </section>

        <section ref={at(4)} className="land-beat" data-side="right" aria-labelledby="opened-title">
          <article className="sheet land-note" style={{ rotate: "0.9deg" }}>
            <h2 id="opened-title" className="font-display">
              They tear it open
            </h2>
            <p>
              The parcel is waiting for them, with their name on the tag. They pull the ribbon, tear the paper off in strips
              with a finger, and lift the lid. Then they take things out one at a time: unfold the letter, look at the
              photos, play your voice, tear off a promise, scratch the foil off the present.
            </p>
          </article>
        </section>

        <section ref={at(5)} className="land-beat" data-side="right" aria-labelledby="reply-title">
          <Reply titleId="reply-title" reduced={reduced} />
        </section>

        <section ref={at(6)} className="land-beat land-uses" aria-labelledby="uses-title">
          <Uses titleId="uses-title" reduced={reduced} />
        </section>

        <section ref={at(7)} className="land-beat" data-side="left" aria-labelledby="safe-title">
          <article className="sheet land-note land-safe" style={{ rotate: "-0.6deg" }}>
            <h2 id="safe-title" className="font-display">
              How it's kept safe
            </h2>
            <ul>
              <li>
                <strong>No accounts.</strong> You don't sign up, and neither do they. The link is the key.
              </li>
              <li>
                <strong>The code stays hidden.</strong> A gift card code or booking link stays on our server until they
                scratch the foil or answer your question. It never sits in the page waiting to be found.
              </li>
              <li>
                <strong>Gone after {GIFT_LIMITS.keepDays} days.</strong> The gift, its photos, voice note and replies are deleted, or sooner if you delete them.
              </li>
              <li>
                <strong>One honest limit.</strong> Anyone with the link can open the gift, unless you let in only the first few. Send it only to them.
              </li>
            </ul>
          </article>
        </section>

        <section ref={at(8)} className="land-beat land-close" aria-labelledby="close-title">
          <div className="land-close-words">
            <h2 id="close-title" className="font-display">
              Make one for someone
            </h2>
            <p>Say who it's for, fill the box, wrap it. It takes a few minutes.</p>
            <MakeButton buttonRef={setCloseMake} />
          </div>
          <footer className="land-foot">Handsel: a little something. Built for Netlify Unwrapped 2026. Runs on Netlify Server.</footer>
        </section>
      </main>
    </div>
  );
}
