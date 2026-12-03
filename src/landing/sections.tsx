import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { GiftObjectView } from "../gift/objects";
import { GIFT_LIMITS } from "../../shared/gift";
import { SAMPLE_GIFT } from "../gift/sample";
import { countWord } from "../make/copy";
import { Prints, VoiceCard } from "./keepsakes";

/** True once the element has been at least partly on screen. */
function useSeen<T extends Element>(margin = "-25% 0px") {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true);
      },
      { rootMargin: margin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [margin, seen]);
  return [ref, seen] as const;
}

const objectOf = (type: string) => SAMPLE_GIFT.objects.find((o) => o.type === type);

/* ---------- What goes in the box ---------- */

/**
 * The sample's coupon and ticket remember in this browser that they were
 * torn or scratched. Forget that on each visit, so they play again.
 */
export function forgetSample() {
  try {
    const ids = SAMPLE_GIFT.objects.map((o) => o.id);
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key?.startsWith("tear-here:") && ids.some((id) => key.includes(`:${id}`))) window.localStorage.removeItem(key);
    }
  } catch {
    // No storage: nothing was remembered.
  }
}

/** Presses one of the object's own buttons, by its text, to show what it does. */
function press(root: HTMLElement, label: RegExp) {
  const button = [...root.querySelectorAll("button")].find((b) => label.test(b.textContent ?? ""));
  button?.click();
}

interface ThingProps {
  type: string;
  tilt: number;
  children: ReactNode;
  /** Shows what the object does, once, after it comes into view. */
  play?(root: HTMLElement): void;
  /** Draws the thing instead of the real object (photos and voice, which load from the server). */
  drawn?(seen: boolean): ReactNode;
}

function Thing({ type, tilt, children, play, drawn }: ThingProps) {
  const object = objectOf(type);
  const [ref, seen] = useSeen<HTMLDivElement>();
  // The folded letter is drawn as three copies of its page (one per fold), so
  // it is put on the table only as it comes near, and opens as it arrives:
  // the page then holds its words once.
  const [nearRef, near] = useSeen<HTMLDivElement>("0px 0px 35% 0px");
  const playRef = useRef(play);
  playRef.current = play;
  useEffect(() => {
    const root = ref.current;
    if (!seen || !root || !playRef.current) return;
    const timer = window.setTimeout(() => playRef.current?.(root), 900);
    return () => window.clearTimeout(timer);
  }, [seen, ref]);
  if (!object && !drawn) return null;
  return (
    <div ref={ref} className="land-thing">
      <div ref={nearRef} className="land-thing-object" data-type={type} style={{ rotate: `${tilt}deg` }}>
        {drawn
          ? drawn(seen)
          : object &&
            (type !== "letter" || near) && (
              // The letter is "picked up" as it comes into view, and unfolds in the hand.
              <GiftObjectView object={object} gift={SAMPLE_GIFT} held={type === "letter" ? seen : undefined} />
            )}
      </div>
      <p className="land-caption">{children}</p>
    </div>
  );
}

export function Inside({ titleId, reduced }: { titleId: string; reduced: boolean }) {
  return (
    <div className="land-inside-col">
      <article className="sheet land-note" style={{ rotate: "0.8deg" }}>
        <h2 id={titleId} className="font-display">
          What goes in the box
        </h2>
        <p>
          Up to {countWord(GIFT_LIMITS.objectsMax)} things, each one something they can hold for a moment: a letter in your words, photos of times you
          shared, your voice, promises they can cash in, and the real present.
        </p>
      </article>
      <Thing type="letter" tilt={-1.2}>
        A letter in your own words. It arrives folded and opens when they pick it up.
      </Thing>
      <Thing type="photos" tilt={0.6} drawn={(seen) => <Prints play={seen} reduced={reduced} />}>
        Up to {countWord(GIFT_LIMITS.photosMax)} photos of moments you shared, each with a line written under it.
      </Thing>
      <Thing type="voice" tilt={-0.8} drawn={(seen) => <VoiceCard play={seen} reduced={reduced} />}>
        Your voice, up to {GIFT_LIMITS.voiceSeconds} seconds, recorded right there in the browser.
      </Thing>
      <Thing type="coupons" tilt={1.1} play={(root) => press(root, /^Redeem/)}>
        Promises, as coupons. When they tear one off, you hear about it. Tear off another one yourself.
      </Thing>
      <Thing type="ticket" tilt={-0.7} play={(root) => press(root, /^Reveal/)}>
        The real present, bought wherever you like: a gift card, concert tickets, a booking. Its code or link waits
        under foil, or behind a question only they can answer.
      </Thing>
    </div>
  );
}

/* ---------- What they did ---------- */

const LINES: Array<{ when: string; what: ReactNode }> = [
  { when: "7:42 pm", what: "Maya opened it." },
  { when: "7:45 pm", what: "Tore off a promise: One slow breakfast, made by me." },
  { when: "7:46 pm", what: "Scratched the foil off the ticket." },
  {
    when: "7:51 pm",
    what: (
      <>
        Wrote back: <span className="font-hand land-said">"Sunday? I'll bring the good jam."</span>
      </>
    ),
  },
];

export function Reply({ titleId, reduced }: { titleId: string; reduced: boolean }) {
  const [ref, seen] = useSeen<HTMLOListElement>("0px 0px -15% 0px");
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (reduced) {
      setShown(LINES.length);
      return;
    }
    const timers = LINES.map((_, i) => window.setTimeout(() => setShown(i + 1), 350 + i * 900));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [seen, reduced]);

  return (
    <article className="sheet land-note land-log" style={{ rotate: "1deg" }}>
      <h2 id={titleId} className="font-display">
        You see what they did
      </h2>
      <p>
        You keep a page of your own for the gift. It fills in as things happen, so you know it landed, even from the
        other side of the world.
      </p>
      <div className="land-log-page">
        <p className="land-log-head">For Maya, from you</p>
        <ol ref={ref} aria-label="What happened">
          {LINES.map((line, i) => (
            <li key={line.when} data-shown={i < shown || undefined} aria-hidden={i >= shown || undefined}>
              <time>{line.when}</time>
              <span>{line.what}</span>
            </li>
          ))}
        </ol>
      </div>
    </article>
  );
}

/* ---------- What it's for ---------- */

const draw = (seen: boolean, reduced: boolean, delay = 0) => ({
  initial: { pathLength: reduced ? 1 : 0 },
  animate: { pathLength: seen || reduced ? 1 : 0 },
  transition: { duration: reduced ? 0 : 0.9, delay, ease: [0.3, 0, 0.2, 1] as const },
});

function Postmark({ seen, reduced }: { seen: boolean; reduced: boolean }) {
  return (
    <svg viewBox="0 0 120 64" className="land-mark" aria-hidden>
      <motion.circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" strokeWidth="2.5" {...draw(seen, reduced)} />
      {[22, 32, 42].map((y, i) => (
        <motion.path
          key={y}
          d={`M60 ${y} q8 -6 16 0 t16 0 t16 0`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          {...draw(seen, reduced, 0.4 + i * 0.12)}
        />
      ))}
    </svg>
  );
}

function CircledDate({ seen, reduced }: { seen: boolean; reduced: boolean }) {
  return (
    <svg viewBox="0 0 120 64" className="land-mark" aria-hidden>
      <text x="60" y="44" textAnchor="middle" className="land-mark-date">
        14
      </text>
      <motion.path
        d="M38 30 C38 10, 84 8, 86 30 C88 52, 40 56, 36 34 C34 22, 52 14, 66 15"
        fill="none"
        stroke="var(--color-cranberry)"
        strokeWidth="3"
        strokeLinecap="round"
        {...draw(seen, reduced, 0.2)}
      />
    </svg>
  );
}

function Foil({ seen, reduced }: { seen: boolean; reduced: boolean }) {
  return (
    <div className="land-foil" aria-hidden>
      <span>4F7K 2Q9M</span>
      <motion.i
        initial={{ scaleX: 1 }}
        animate={{ scaleX: seen && !reduced ? 0 : 1, opacity: seen && reduced ? 0 : 1 }}
        transition={{ duration: reduced ? 0 : 1.1, delay: 0.3, ease: [0.3, 0, 0.2, 1] }}
      />
    </div>
  );
}

function Stub({ seen, reduced }: { seen: boolean; reduced: boolean }) {
  return (
    <div className="land-stub" aria-hidden>
      <span>One Saturday, phones away</span>
      <motion.b
        initial={{ rotate: 0, x: 0 }}
        animate={seen ? { rotate: 7, x: 10, y: 4 } : { rotate: 0, x: 0 }}
        transition={{ duration: reduced ? 0 : 0.6, delay: 0.3, ease: [0.3, 0, 0.2, 1] }}
      >
        Redeem
      </motion.b>
    </div>
  );
}

const USES: Array<{ title: string; body: string; tone: string; tilt: number; Mark: typeof Postmark }> = [
  {
    title: "Someone far away",
    body: "Posting a parcel abroad takes weeks and costs more than what's inside. This gets there tonight, and they still get to unwrap something.",
    tone: "core",
    tilt: -1.4,
    Mark: Postmark,
  },
  {
    title: "A present that will arrive late",
    body: "What you ordered comes on Thursday; the birthday is today. Send the letter and the order confirmation now, so today has something to open.",
    tone: "blush",
    tilt: 1.2,
    Mark: CircledDate,
  },
  {
    title: "A gift card that deserves better than an email",
    body: "Tuck the code inside, under foil, next to a letter that says why you chose it.",
    tone: "marigold",
    tilt: -0.6,
    Mark: Foil,
  },
  {
    title: "A promise instead of a thing",
    body: "Breakfast in bed, a day without phones, the last slice. Write them as coupons; they tear one off when they want it.",
    tone: "core",
    tilt: 1.6,
    Mark: Stub,
  },
];

function Use({ use, reduced }: { use: (typeof USES)[number]; reduced: boolean }) {
  const [ref, seen] = useSeen<HTMLLIElement>();
  const { Mark } = use;
  return (
    <li ref={ref} className="land-use" data-tone={use.tone} style={{ rotate: `${use.tilt}deg` }}>
      <Mark seen={seen} reduced={reduced} />
      <h3 className="font-display">{use.title}</h3>
      <p>{use.body}</p>
    </li>
  );
}

export function Uses({ titleId, reduced }: { titleId: string; reduced: boolean }) {
  return (
    <div className="land-uses-inner" data-reduced={reduced || undefined}>
      <h2 id={titleId} className="sheet font-display land-uses-title">
        What it's for
      </h2>
      <ul>
        {USES.map((use) => (
          <Use key={use.title} use={use} reduced={reduced} />
        ))}
      </ul>
    </div>
  );
}
