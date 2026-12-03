import { type CSSProperties, useEffect, useId, useRef, useState } from "react";
import { GIFT_API, type VoiceObject } from "../../../shared/gift";
import { musicBox } from "../../sound";
import { clockTime } from "./logic/photos";
import type { ObjectProps } from "./types";

type Status = "idle" | "loading" | "error";

/**
 * A voice note: a little tape in a paper sleeve with a label written on it.
 * Plays through a real audio element, so it streams and seeks as audio
 * should; only one sound at a time, so the music box stops when it starts.
 */
export function VoiceNote({ object, gift, preview, held }: ObjectProps<VoiceObject>) {
  // Lying on the table it is only looked at: the player appears once it is picked up.
  const onTable = held === false;
  const titleId = useId();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(object.seconds);
  const title = object.title.trim() || "A voice note";

  // Put back on the table, it stops.
  useEffect(() => {
    if (held === false) audioRef.current?.pause();
  }, [held]);

  // Smooth progress while playing; timeupdate alone ticks only a few times a second.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const a = audioRef.current;
      if (a) setTime(a.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  async function toggle() {
    const a = audioRef.current;
    if (!a) return;
    if (!a.paused) {
      a.pause();
      return;
    }
    musicBox.stop();
    if (status === "error") a.load();
    setStatus("loading");
    try {
      if (a.ended || a.currentTime >= length - 0.05) a.currentTime = 0;
      await a.play();
      setStatus("idle");
    } catch (err) {
      // A pause before playback began is not a failure.
      setStatus(err instanceof DOMException && err.name === "AbortError" ? "idle" : "error");
    }
  }

  function seek(value: number) {
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = value;
    setTime(value);
  }

  // Recordings straight from a browser often do not know their own length; the gift does.
  function learnLength() {
    const d = audioRef.current?.duration;
    if (d && Number.isFinite(d) && d > 0) setLength(d);
  }

  const progress = length > 0 ? Math.min(1, time / length) : 0;
  const statusText =
    status === "error"
      ? "The recording didn't load. Press play to try again."
      : status === "loading"
        ? "Loading…"
        : "";

  return (
    <article
      className="gobj-voice"
      data-preview={preview || undefined}
      data-playing={playing || undefined}
      aria-labelledby={titleId}
    >
      <div className="gobj-voice-label">
        <h2 id={titleId} className="font-hand">
          {title}
        </h2>
        <p>
          A voice note from {gift.from}, {clockTime(length)}
        </p>
      </div>
      <div className="gobj-voice-tape" aria-hidden>
        <Reel />
        <span className="gobj-voice-ribbon" />
        <Reel />
      </div>
      {!preview && (
        <>
          <audio
            ref={audioRef}
            src={GIFT_API.media(object.key)}
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPlaying={() => setStatus("idle")}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              setTime(length);
            }}
            onWaiting={() => setStatus("loading")}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onLoadedMetadata={learnLength}
            onDurationChange={learnLength}
            onError={() => {
              setPlaying(false);
              setStatus("error");
            }}
          />
          <div className="gobj-voice-controls" hidden={onTable}>
            <button
              type="button"
              className="gobj-voice-play"
              aria-label={playing ? "Pause the voice note" : "Play the voice note"}
              aria-describedby={titleId}
              onClick={() => void toggle()}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
                {playing ? (
                  <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" />
                ) : (
                  <path d="M8 5.2v13.6L19 12z" fill="currentColor" />
                )}
              </svg>
            </button>
            <input
              type="range"
              className="gobj-voice-seek"
              min={0}
              max={length}
              step={0.1}
              value={Math.min(time, length)}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Position in the voice note"
              aria-valuetext={`${clockTime(time)} of ${clockTime(length)}`}
              style={{ "--p": progress } as CSSProperties}
            />
            <span className="gobj-voice-time">
              {clockTime(time)} / {clockTime(length)}
            </span>
          </div>
          <p className="gobj-voice-status" aria-live="polite" hidden={onTable}>
            {statusText}
          </p>
        </>
      )}
    </article>
  );
}

/** A tape reel: a hub with three spokes, turning while the note plays. */
function Reel() {
  return (
    <svg className="gobj-reel" viewBox="0 0 40 40">
      <circle cx="20" cy="20" r="17" className="gobj-reel-tape" />
      <circle cx="20" cy="20" r="8.5" className="gobj-reel-hub" />
      {[0, 120, 240].map((a) => (
        <rect key={a} x="18.6" y="11.5" width="2.8" height="6" rx="1" className="gobj-reel-spoke" transform={`rotate(${a} 20 20)`} />
      ))}
    </svg>
  );
}
