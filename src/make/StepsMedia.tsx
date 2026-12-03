/** The steps made of files: photographs and a voice note. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch } from "react";
import { GIFT_LIMITS } from "../../shared/gift";
import { useMediaQuery } from "../ui/effects";
import { buildGift, canAddPhoto, type Action, type Draft } from "./draft";
import { PHOTO_PROBLEM, VOICE_PROBLEM, baseType, clock, mediaUrl, pickRecordingType, rememberLocal, uploadMedia } from "./media";
import { SidePreview } from "./preview";
import { Field, PlusIcon } from "./ui";
import type { PhotoUploads } from "./uploads";

/* ---------- 3. Photos ---------- */

interface PhotosStepProps {
  draft: Draft;
  dispatch: Dispatch<Action>;
  uploads: PhotoUploads;
}

export function PhotosStep({ draft, dispatch, uploads }: PhotosStepProps) {
  const roll = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState("");
  const [leftOut, setLeftOut] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);

  // Prints move and go under the keyboard; focus follows to a button that is still there and still works.
  useEffect(() => {
    if (!focusId) return;
    const wanted = focusId.split(" ").map((id) => document.getElementById(id));
    const target = wanted.find((el) => el instanceof HTMLButtonElement && !el.disabled) ?? document.getElementById("photo-add");
    target?.focus();
    setFocusId(null);
  }, [focusId]);
  const touch = useMediaQuery("(pointer: coarse)");
  const { photos } = draft;
  const count = photos.length + uploads.pending.length;
  const room = GIFT_LIMITS.photosMax - count;

  function take(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    input.value = "";
    if (files.length === 0) return;
    const skipped = uploads.add(files, room);
    setLeftOut(skipped);
    setSaid(`${files.length - skipped} ${files.length - skipped === 1 ? "photo" : "photos"} being added.`);
  }

  return (
    <div className="mk-photos">
      {count > 0 ? (
        <ul className="mk-prints">
          {photos.map((photo, i) => (
            <li key={photo.id} className="mk-print">
              <img className="mk-print-image" src={mediaUrl(photo.key)} alt={photo.caption.trim() || `Photo ${i + 1}`} />
              <Field
                id={`caption-${photo.id}`}
                label={`Caption for photo ${i + 1}`}
                hideLabel
                value={photo.caption}
                max={GIFT_LIMITS.photoCaption}
                onChange={(value) => dispatch({ type: "photo-caption", id: photo.id, value })}
                multiline
                singleLine
                rows={1}
                inputClassName="mk-caption-input font-hand"
                placeholder="Write a line on it"
              />
              <div className="mk-print-actions">
                <button
                  type="button"
                  className="mk-print-btn"
                  id={`photo-${photo.id}-earlier`}
                  disabled={i === 0}
                  aria-label={`Move photo ${i + 1} earlier`}
                  onClick={() => {
                    dispatch({ type: "move-photo", id: photo.id, by: -1 });
                    setFocusId(`photo-${photo.id}-earlier photo-${photo.id}-later`);
                    setSaid(`Photo moved to place ${i}.`);
                  }}
                >
                  Earlier
                </button>
                <button
                  type="button"
                  className="mk-print-btn"
                  id={`photo-${photo.id}-later`}
                  disabled={i === photos.length - 1}
                  aria-label={`Move photo ${i + 1} later`}
                  onClick={() => {
                    dispatch({ type: "move-photo", id: photo.id, by: 1 });
                    setFocusId(`photo-${photo.id}-later photo-${photo.id}-earlier`);
                    setSaid(`Photo moved to place ${i + 2}.`);
                  }}
                >
                  Later
                </button>
                <button
                  type="button"
                  className="mk-print-btn"
                  id={`photo-${photo.id}-remove`}
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => {
                    const neighbour = photos[i + 1] ?? photos[i - 1];
                    dispatch({ type: "remove-photo", id: photo.id });
                    setFocusId(neighbour ? `photo-${neighbour.id}-remove` : "photo-add");
                    setSaid("Photo removed.");
                  }}
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
          {uploads.pending.map((item) => (
            <li key={item.id} className="mk-print" data-status={item.status}>
              <img className="mk-print-image" src={item.preview} alt="" />
              {item.status === "failed" ? (
                <>
                  <p className="mk-print-note mk-error" role="alert">
                    {PHOTO_PROBLEM[item.problem ?? "server"]}
                  </p>
                  <div className="mk-print-actions">
                    {item.problem !== "unreadable" && item.problem !== "unsupported" && item.problem !== "too_large" && (
                      <button type="button" className="mk-print-btn" onClick={() => uploads.retry(item.id)}>
                        Try again
                      </button>
                    )}
                    <button
                      type="button"
                      className="mk-print-btn"
                      onClick={() => {
                        uploads.remove(item.id);
                        setFocusId("photo-add");
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="mk-print-note">
                    {item.status === "preparing" ? "Making it smaller" : `Sending, ${Math.round(item.progress * 100)}%`}
                  </p>
                  <progress
                    className="mk-progress"
                    max={1}
                    value={item.status === "preparing" ? undefined : item.progress}
                    aria-label={`Uploading ${item.name}`}
                  />
                  <div className="mk-print-actions">
                    <button
                      type="button"
                      className="mk-print-btn"
                      onClick={() => {
                        uploads.remove(item.id);
                        setFocusId("photo-add");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        // On a wide screen, where the prints will lie once they are chosen.
        <div className="mk-photos-empty" aria-hidden="true">
          <span />
          <span />
        </div>
      )}

      <div className="mk-photos-side">
        <input ref={roll} type="file" accept="image/*" multiple hidden onChange={(e) => take(e.currentTarget)} />
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => take(e.currentTarget)} />

        <div className="flex flex-wrap items-center gap-3">
          <button
            id="photo-add"
            type="button"
            className="btn btn-primary"
            disabled={!canAddPhoto(draft, uploads.pending.length)}
            onClick={() => roll.current?.click()}
          >
            {room > 0 && <PlusIcon />} {count === 0 ? "Choose photos" : room > 0 ? "Add more" : "The box is full"}
          </button>
          {touch && (
            <button type="button" className="btn btn-quiet" disabled={!canAddPhoto(draft, uploads.pending.length)} onClick={() => camera.current?.click()}>
              Take a photo
            </button>
          )}
          <p className="text-sm text-cream/70">
            {count} of {GIFT_LIMITS.photosMax}
          </p>
        </div>
        {leftOut > 0 && (
          <p className="mk-felt-error" role="status">
            A box holds {GIFT_LIMITS.photosMax} photos, so {leftOut === 1 ? "one was" : `${leftOut} were`} left out.
          </p>
        )}
        {photos.length > 0 && (
          <div className="mk-on-dark mt-7 max-w-[24rem]">
            <Field
              id="photos-title"
              label="Written on the envelope (optional)"
              labelClassName="mk-label mk-label-dark"
              value={draft.photosTitle}
              max={GIFT_LIMITS.mediaTitle}
              onChange={(value) => dispatch({ type: "text", field: "photosTitle", value })}
              inputClassName="mk-dark-input font-display"
              placeholder="This year, in pictures"
            />
          </div>
        )}
        <p className="mt-6 max-w-[46ch] text-[0.95rem] text-cream/70">
          Photos are stored with the gift so the link works, and anyone who has the gift's link can see them. They are deleted after{" "}
          {GIFT_LIMITS.keepDays} days, or within 24 hours if you add one and then leave it out of the gift you send.
        </p>
        <p className="mt-2 max-w-[46ch] text-[0.95rem] text-cream/70">
          They are made smaller on this device before they are sent. That also strips out where and when they were taken.
        </p>
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}

/* ---------- 4. A voice note ---------- */

type Mode = "idle" | "asking" | "recording" | "sending";

interface Session {
  recorder: MediaRecorder;
  stream: MediaStream;
  audio: AudioContext | null;
  frame: number;
  timer: number;
  started: number;
  /** Set when the giver leaves or cancels: the recording is thrown away. */
  discard: boolean;
}

function recordingType(): string | null {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
  return pickRecordingType((type) => MediaRecorder.isTypeSupported(type));
}

function refusal(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "The microphone is blocked for this page. Allow it in your browser's site settings, then try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found on this device.";
  if (name === "NotReadableError") return "The microphone is in use by something else. Close it there, then try again.";
  return "Recording couldn't start. Try again.";
}

interface VoiceStepProps {
  draft: Draft;
  dispatch: Dispatch<Action>;
}

export function VoiceStep({ draft, dispatch }: VoiceStepProps) {
  const [mode, setMode] = useState<Mode>("idle");
  const [left, setLeft] = useState<number>(GIFT_LIMITS.voiceSeconds);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(0);
  const session = useRef<Session | null>(null);
  const meter = useRef<HTMLDivElement>(null);
  const upload = useRef<AbortController | null>(null);
  const type = recordingType();
  const { voice } = draft;
  const card = useRef<HTMLDivElement>(null);
  const message = useRef<HTMLParagraphElement>(null);
  const { gift } = useMemo(() => buildGift(draft), [draft]);
  const to = draft.to.trim();

  // Each state of the recorder swaps its buttons for others. Focus goes to what the person needs next:
  // the message when something went wrong, else the first control now on the card, else the card itself.
  const view = `${mode}|${voice ? voice.key : ""}|${problem ?? ""}`;
  const lastView = useRef(view);
  useLayoutEffect(() => {
    if (lastView.current === view) return;
    lastView.current = view;
    if (mode === "asking") return;
    if (problem && mode === "idle") {
      message.current?.focus();
      return;
    }
    const control = card.current?.querySelector<HTMLElement>("button:not([disabled])");
    (control ?? card.current)?.focus();
  }, [view, mode, problem]);

  function release(s: Session) {
    window.clearInterval(s.timer);
    cancelAnimationFrame(s.frame);
    s.stream.getTracks().forEach((track) => track.stop());
    void s.audio?.close().catch(() => {});
  }

  // Leaving the step mid-recording throws the recording away and frees the microphone.
  useEffect(
    () => () => {
      const s = session.current;
      if (s) {
        s.discard = true;
        if (s.recorder.state !== "inactive") s.recorder.stop();
        release(s);
      }
      upload.current?.abort();
    },
    [],
  );

  async function finish(blob: Blob, seconds: number) {
    if (seconds < 1 || blob.size === 0) {
      setMode("idle");
      setProblem("That was too short to keep. Hold on a little longer next time.");
      return;
    }
    if (blob.size > GIFT_LIMITS.voiceBytes) {
      setMode("idle");
      setProblem(VOICE_PROBLEM.too_large);
      return;
    }
    setMode("sending");
    setSent(0);
    const stop = new AbortController();
    upload.current = stop;
    const result = await uploadMedia("voice", blob, { signal: stop.signal, onProgress: setSent });
    if (stop.signal.aborted) return;
    setMode("idle");
    if (!result.ok) {
      setProblem(VOICE_PROBLEM[result.problem]);
      return;
    }
    rememberLocal(result.key, URL.createObjectURL(blob));
    dispatch({ type: "set-voice", voice: { key: result.key, seconds: Math.min(GIFT_LIMITS.voiceSeconds, Math.max(1, Math.round(seconds * 10) / 10)) } });
  }

  async function record() {
    if (!type || mode !== "idle") return;
    setProblem(null);
    setMode("asking");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      setMode("idle");
      setProblem(refusal(error));
      return;
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 64_000 });
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setMode("idle");
      setProblem("This browser can't record sound here. You can send the box without a voice note.");
      return;
    }

    const chunks: Blob[] = [];
    const s: Session = { recorder, stream, audio: null, frame: 0, timer: 0, started: performance.now(), discard: false };
    session.current = s;

    // The level meter: how loud the microphone hears things, drawn without re-rendering.
    try {
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 256;
      audio.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const draw = () => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
        meter.current?.style.setProperty("--level", Math.min(1, peak * 1.6).toFixed(3));
        s.frame = requestAnimationFrame(draw);
      };
      s.audio = audio;
      s.frame = requestAnimationFrame(draw);
    } catch {
      // No meter; recording still works.
    }

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = () => {
      const seconds = (performance.now() - s.started) / 1000;
      release(s);
      if (session.current === s) session.current = null;
      if (s.discard) return;
      void finish(new Blob(chunks, { type: baseType(type) }), seconds);
    };
    recorder.onerror = () => {
      s.discard = true;
      release(s);
      session.current = null;
      setMode("idle");
      setProblem("The recording stopped unexpectedly. Try again.");
    };

    setLeft(GIFT_LIMITS.voiceSeconds);
    s.timer = window.setInterval(() => {
      const remaining = GIFT_LIMITS.voiceSeconds - (performance.now() - s.started) / 1000;
      setLeft(Math.max(0, Math.ceil(remaining)));
      if (remaining <= 0 && recorder.state !== "inactive") recorder.stop();
    }, 200);
    s.started = performance.now();
    recorder.start(500);
    setMode("recording");
  }

  function stop() {
    const s = session.current;
    if (s && s.recorder.state !== "inactive") s.recorder.stop();
  }

  const status =
    mode === "recording"
      ? `Recording. ${left} seconds left.`
      : mode === "sending"
        ? "Saving the recording."
        : mode === "asking"
          ? "Waiting for the microphone."
          : voice
            ? "Recording saved."
            : "";

  return (
    <div className="mk-media">
      <div className="mk-media-main max-w-[30rem]">
        <div ref={card} className="mk-voice" data-mode={mode} tabIndex={-1}>
          {voice && mode === "idle" ? (
            <>
              <p className="font-display text-xl">Your voice note</p>
              <p className="mt-0.5 text-sm text-ink/70">{clock(voice.seconds)} long</p>
              <audio className="mk-voice-player" controls preload="metadata" src={mediaUrl(voice.key)} />
              <div className="mt-4 flex flex-wrap gap-3">
                {type && (
                  <button type="button" className="btn mk-btn-line mk-btn-small" onClick={() => void record()}>
                    Record again
                  </button>
                )}
                <button type="button" className="mk-link mk-underline-clear" onClick={() => dispatch({ type: "set-voice", voice: null })}>
                  Remove it
                </button>
              </div>
            </>
          ) : mode === "recording" ? (
            <>
              <p className="font-display text-xl">Recording</p>
              <p className="mk-voice-clock" aria-hidden="true">
                {clock(left)} <span>left</span>
              </p>
              <div ref={meter} className="mk-meter" aria-hidden="true">
                <span />
              </div>
              <button type="button" className="btn btn-ink mt-5" onClick={stop}>
                Stop and keep it
              </button>
            </>
          ) : mode === "sending" ? (
            <>
              <p className="font-display text-xl">Saving it</p>
              <progress className="mk-progress mt-4" max={1} value={sent} aria-label="Uploading the recording" />
            </>
          ) : type ? (
            <>
              <p className="font-display text-xl">Say it out loud</p>
              <p className="mt-1 max-w-[36ch] text-[0.95rem] text-ink/75">
                Up to {GIFT_LIMITS.voiceSeconds} seconds. You can listen back and record again before anything goes in the box.
              </p>
              <p className="mt-2 max-w-[38ch] text-[0.9rem] text-ink/70">
                The recording is stored with the gift so the link works, and anyone who has the gift's link can play it. It is deleted
                after {GIFT_LIMITS.keepDays} days, or within 24 hours if you leave it out of the gift you send.
              </p>
              <button type="button" className="btn btn-ink mt-5" onClick={() => void record()} disabled={mode === "asking"}>
                {mode === "asking" ? "Waiting for the microphone" : "Start recording"}
              </button>
            </>
          ) : (
            <>
              <p className="font-display text-xl">Recording isn't available here</p>
              <p className="mt-1 max-w-[38ch] text-[0.95rem] text-ink/75">
                This browser can't record sound on this page. Try Chrome, Safari or Firefox on a phone or computer with a microphone. The
                box can be sent without a voice note.
              </p>
            </>
          )}
        </div>

        {problem && (
          <p ref={message} className="mk-felt-error" role="alert" tabIndex={-1}>
            {problem}
          </p>
        )}
      </div>

      <SidePreview
        to={to}
        gift={gift}
        objects={gift.objects.filter((o) => o.type === "voice")}
        blank="Once it's recorded, the voice note shows here as it will be in the box."
      >
        {voice && (
          <div className="mk-on-dark mt-7 max-w-[24rem] lg:mt-8">
            <Field
              id="voice-title"
              label="A name for it (optional)"
              labelClassName="mk-label mk-label-dark"
              value={draft.voiceTitle}
              max={GIFT_LIMITS.mediaTitle}
              onChange={(value) => dispatch({ type: "text", field: "voiceTitle", value })}
              inputClassName="mk-dark-input font-display"
              placeholder="A message from me"
            />
          </div>
        )}
      </SidePreview>
      <p className="sr-only" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
