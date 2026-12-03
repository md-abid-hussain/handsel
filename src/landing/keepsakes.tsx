/**
 * Photos and a voice note for the front page. The real ones load their
 * pictures and sound from the server, and this page makes no server calls,
 * so these are drawn: prints of three made-up moments, and a voice note card.
 */
import { useEffect, useState } from "react";
import { motion } from "motion/react";

const PRINTS = [
  {
    caption: "The lake, the morning it rained",
    scene: (
      <>
        <rect width="160" height="120" fill="#F3E3D3" />
        <path d="M0 62 L34 34 L58 52 L86 24 L122 54 L160 38 V120 H0 Z" fill="#1F5A4E" />
        <rect y="70" width="160" height="50" fill="#1C2A4A" />
        <path d="M0 70 H160" stroke="#F5EBDD" strokeOpacity=".5" />
        <g stroke="#1C2A4A" strokeOpacity=".45" strokeWidth="1.4" strokeLinecap="round">
          {[12, 30, 48, 66, 84, 102, 120, 138, 152].map((x, i) => (
            <path key={x} d={`M${x} ${6 + (i % 3) * 9} l-4 10`} />
          ))}
        </g>
        <path d="M66 86 q8 -4 16 0" stroke="#F5EBDD" strokeOpacity=".55" fill="none" />
      </>
    ),
  },
  {
    caption: "Pancakes at 2am, your kitchen",
    scene: (
      <>
        <rect width="160" height="120" fill="#EFA72B" />
        <rect y="72" width="160" height="48" fill="#B98B5E" />
        <ellipse cx="80" cy="84" rx="40" ry="11" fill="#FBF7F0" />
        {[0, 1, 2, 3].map((i) => (
          <ellipse key={i} cx="80" cy={78 - i * 5} rx="25" ry="7" fill="#D99A4E" stroke="#6F4E2E" strokeWidth="1" />
        ))}
        <rect x="18" y="56" width="22" height="26" rx="3" fill="#C5283D" />
        <rect x="124" y="58" width="20" height="24" rx="3" fill="#1C2A4A" />
      </>
    ),
  },
  {
    caption: "Platform 4, waving",
    scene: (
      <>
        <rect width="160" height="120" fill="#1C2A4A" />
        <circle cx="128" cy="22" r="9" fill="#F5EBDD" />
        <rect x="10" y="48" width="132" height="40" rx="8" fill="#C5283D" />
        {[22, 50, 78, 106].map((x) => (
          <rect key={x} x={x} y="56" width="20" height="14" rx="2" fill="#EFA72B" />
        ))}
        <rect y="88" width="160" height="32" fill="#0E3A35" />
        <path d="M0 96 H160" stroke="#F5EBDD" strokeOpacity=".35" strokeDasharray="10 8" />
      </>
    ),
  },
];

/** Resting places of the prints, top first. */
const DEPTH = [
  { rotate: -2.5, x: 0, y: 0 },
  { rotate: 4.5, x: 14, y: -8 },
  { rotate: -7, x: -16, y: 6 },
];

export function Prints({ play, reduced }: { play: boolean; reduced: boolean }) {
  const [order, setOrder] = useState([0, 1, 2]);
  const [leaving, setLeaving] = useState<number | null>(null);

  const next = () => {
    if (leaving !== null) return;
    const top = order[0] ?? 0;
    if (reduced) {
      setOrder((o) => [...o.slice(1), o[0] ?? 0]);
      return;
    }
    setLeaving(top);
    window.setTimeout(() => {
      setOrder((o) => [...o.slice(1), o[0] ?? 0]);
      setLeaving(null);
    }, 420);
  };

  // Seen for the first time: the top print slides out and is tucked under.
  useEffect(() => {
    if (!play) return;
    const timer = window.setTimeout(next, 900);
    return () => window.clearTimeout(timer);
  }, [play]);

  return (
    <div className="land-prints">
      <div className="land-prints-stack" role="img" aria-label={`Three photographs: ${PRINTS.map((p) => p.caption).join("; ")}`}>
        {PRINTS.map((print, i) => {
          const depth = Math.max(0, order.indexOf(i));
          const rest = DEPTH[depth] ?? DEPTH[0]!;
          const out = leaving === i;
          return (
            <motion.figure
              key={print.caption}
              className="land-print"
              style={{ zIndex: 10 - depth }}
              initial={false}
              animate={out ? { x: "62%", y: -10, rotate: 10 } : rest}
              transition={{ duration: reduced ? 0 : 0.42, ease: [0.3, 0, 0.2, 1] }}
            >
              <svg viewBox="0 0 160 120" aria-hidden>
                {print.scene}
              </svg>
              <figcaption className="font-hand">{print.caption}</figcaption>
            </motion.figure>
          );
        })}
      </div>
      <button type="button" className="land-paper-btn" onClick={next}>
        Next photo
      </button>
    </div>
  );
}

const BARS = [3, 6, 9, 5, 11, 14, 8, 12, 6, 4, 9, 13, 10, 7, 12, 5, 8, 11, 6, 3, 7, 10, 13, 9, 5, 8, 4, 6];

export function VoiceCard({ play, reduced }: { play: boolean; reduced: boolean }) {
  const [time, setTime] = useState(0);
  // Seen for the first time: it plays through once, silently, so the card shows what it is.
  useEffect(() => {
    if (!play || reduced) return;
    const start = performance.now() + 500;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 3800));
      setTime(t);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [play, reduced]);
  const seconds = Math.round(time * 38);

  return (
    <div className="land-voice" role="img" aria-label="A voice note, 38 seconds long, called: Listen when you're on your own">
      <svg viewBox="0 0 40 40" className="land-voice-reel" aria-hidden>
        <circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" strokeWidth="2.5" />
        <g style={{ transform: `rotate(${time < 1 ? 360 * 5 * time : 0}deg)`, transformOrigin: "20px 20px" }}>
          {[0, 120, 240].map((a) => (
            <rect key={a} x="18.6" y="7" width="2.8" height="9" rx="1.2" fill="currentColor" transform={`rotate(${a} 20 20)`} />
          ))}
        </g>
        <circle cx="20" cy="20" r="3.5" fill="currentColor" />
      </svg>
      <div className="land-voice-body">
        <p className="font-hand land-voice-title">Listen when you're on your own</p>
        <div className="land-voice-wave" aria-hidden>
          {BARS.map((h, i) => (
            <i key={i} style={{ height: h * 2, opacity: i / BARS.length < time ? 1 : 0.35 }} />
          ))}
        </div>
        <p className="land-voice-time">
          0:{String(seconds).padStart(2, "0")} / 0:38
        </p>
      </div>
    </div>
  );
}
