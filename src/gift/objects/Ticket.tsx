import {
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useReducedMotion } from "motion/react";
import type { TicketObject } from "../../../shared/gift";
import { sfx } from "../../sound";
import { capturePointer } from "./dom";
import { type Coverage, createCoverage, isRevealed, scratch } from "./logic/coverage";
import { browserMarks, revealKey } from "./logic/marks";
import { linkHost, safeHttpsUrl } from "./logic/paper";
import type { Revealed } from "./logic/reveals";
import { sessionReveals } from "./logic/reveals";
import { askerHeaders } from "../api";
import { browserFetch } from "./logic/server";
import { type UnlockView, type Unlocker, createUnlocker } from "./logic/unlock";
import type { GiftObjectEventHandler, ObjectProps } from "./types";

/** Half the width of the coin's stroke, CSS px. */
const COIN = 15;
const GRID_COLS = 16;
const GRID_ROWS = 6;
/** How long the last of the foil takes to fall away. */
const CLEAR_MS = 420;

const FOIL = "#EFA72B";
const FOIL_PRINT = "#D48E17";
const INK = "#1B1A17";

export function Ticket({ object, gift, preview, held, giftId, state, onEvent }: ObjectProps<TicketObject>) {
  // Lying on the table it is only looked at: no buttons or field until it is picked up.
  const onTable = held === false;
  const titleId = useId();
  const url = safeHttpsUrl(object.url);
  const code = object.code.trim();
  // On a saved gift the server holds the code and link back until asked.
  const sealed = object.sealed && (object.sealed.code || object.sealed.url) ? object.sealed : null;
  const hasCode = sealed ? sealed.code : Boolean(code);
  const hidden = sealed !== null || Boolean(code || url);
  const question = object.lock?.kind === "question" ? object.lock.question : null;

  let panel: ReactNode = null;
  if (hidden) {
    if (preview) {
      panel = question ? (
        <div className="gobj-question-preview">
          <p className="font-hand">{question}</p>
          <span>Answer to open</span>
        </div>
      ) : (
        <div className="gobj-foil-preview" aria-label="Code and link hidden under scratch-off foil" role="img">
          <span>Scratch to reveal</span>
        </div>
      );
    } else if (sealed && giftId) {
      panel = (
        <SealedPanel
          giftId={giftId}
          objectId={object.id}
          hasCode={hasCode}
          question={question}
          openedBefore={state?.unlocked.includes(object.id) ?? false}
          onTable={onTable}
          onEvent={onEvent}
        />
      );
    } else if (sealed) {
      // Held by the server, but this page was not told which saved gift it is.
      panel = <p className="gobj-unlock-before">Open the gift from its link to see this.</p>;
    } else {
      panel = <LocalPanel objectId={object.id} code={code} url={url} onTable={onTable} onEvent={onEvent} />;
    }
  }

  return (
    <div className="gobj-ticket-wrap" data-preview={preview || undefined}>
      <article className="gobj-ticket" aria-labelledby={titleId}>
        <div className="gobj-ticket-main">
          <h2 id={titleId} className="font-display">
            {object.title}
          </h2>
          {object.detail && <p className="gobj-ticket-detail">{object.detail}</p>}
          {panel}
        </div>
        <div className="gobj-ticket-stub">
          <span className="font-display">{object.when || `For ${gift.to}`}</span>
        </div>
      </article>
    </div>
  );
}

/* ---------- No saved gift: the code is in the gift, revealed in this browser ---------- */

function LocalPanel({
  objectId,
  code,
  url,
  onTable,
  onEvent,
}: {
  objectId: string;
  code: string;
  url: string | null;
  onTable: boolean;
  onEvent?: GiftObjectEventHandler | undefined;
}) {
  const marks = browserMarks();
  const [open, setOpen] = useState(() => marks.has(revealKey(objectId)));

  function reveal() {
    if (open) return;
    marks.mark(revealKey(objectId));
    sfx.pop();
    setOpen(true);
    onEvent?.({ objectId, kind: "reveal" });
  }

  return (
    <ScratchPanel
      label={code ? "Scratch to see the code" : "Scratch to see the link"}
      open={open}
      onThreshold={reveal}
      button={open || onTable ? null : { label: code ? "Reveal the code" : "Reveal the link", onClick: reveal }}
    >
      <Secret code={code} url={url ?? ""} onTable={onTable} />
    </ScratchPanel>
  );
}

/* ---------- A saved gift: the server hands the code over ---------- */

function useUnlocker(giftId: string, objectId: string, onEvent?: GiftObjectEventHandler): [Unlocker, UnlockView] {
  const report = useRef(onEvent);
  report.current = onEvent;
  const [unlocker] = useState(() =>
    createUnlocker({
      fetch: browserFetch,
      giftId,
      objectId,
      memory: sessionReveals(),
      // The same headers the gift was loaded with: the sender's own browser answers as the sender.
      asker: () => askerHeaders(giftId),
      onOpen: () => {
        sfx.pop();
        report.current?.({ objectId, kind: "reveal" });
      },
    }),
  );
  const view = useSyncExternalStore(unlocker.subscribe, unlocker.get, unlocker.get);
  return [unlocker, view];
}

/** What to say about an unlock that has not (yet) worked. Null when there is nothing to say. */
function unlockMessage(view: UnlockView): string | null {
  switch (view.phase) {
    case "asking":
      return "Opening it…";
    case "wrong":
      return view.triesLeft > 0
        ? `That's not it. ${view.triesLeft} ${view.triesLeft === 1 ? "try" : "tries"} left.`
        : "That's not it, and that was the last try for now. Try again in a few minutes.";
    case "needs_answer":
      return "Type your answer first.";
    case "wait":
      return "Too many tries. Try again in a few minutes.";
    case "failed":
      return view.reason === "offline"
        ? "Couldn't reach the server. Check your connection and try again."
        : "Something went wrong on our side. Try again.";
    case "closed":
      if (view.reason === "limit_reached") return "This gift has been opened by as many people as it allows, so this can't be opened here.";
      return view.reason === "locked" ? "This gift isn't ready to open yet." : "This ticket can't be opened any more.";
    default:
      return null;
  }
}

function SealedPanel({
  giftId,
  objectId,
  hasCode,
  question,
  openedBefore,
  onTable,
  onEvent,
}: {
  giftId: string;
  objectId: string;
  hasCode: boolean;
  question: string | null;
  openedBefore: boolean;
  onTable: boolean;
  onEvent?: GiftObjectEventHandler | undefined;
}) {
  const [unlocker, view] = useUnlocker(giftId, objectId, onEvent);
  const open = view.phase === "open";
  const before = openedBefore && !open ? (
    <p className="gobj-unlock-before">
      You've opened this before. {question ? "Answer again" : "Scratch it again"} to see it.
    </p>
  ) : null;

  if (question) {
    return (
      <>
        {before}
        <QuestionPanel question={question} unlocker={unlocker} view={view} hasCode={hasCode} onTable={onTable} />
      </>
    );
  }

  const message = unlockMessage(view);
  const retry = view.phase === "failed";
  return (
    <>
      {before}
      <ScratchPanel
        label={hasCode ? "Scratch to see the code" : "Scratch to see the link"}
        open={open}
        onThreshold={() => void unlocker.unlock()}
        button={
          open || onTable || view.phase === "closed"
            ? null
            : {
                label: retry ? "Try again" : hasCode ? "Reveal the code" : "Reveal the link",
                onClick: () => void (retry ? unlocker.retry() : unlocker.unlock()),
                busy: view.phase === "asking",
              }
        }
        status={message}
        tone={view.phase}
      >
        {open ? <Secret code={view.code} url={view.url} onTable={onTable} /> : null}
      </ScratchPanel>
    </>
  );
}

function QuestionPanel({
  question,
  unlocker,
  view,
  hasCode,
  onTable,
}: {
  question: string;
  unlocker: Unlocker;
  view: UnlockView;
  hasCode: boolean;
  onTable: boolean;
}) {
  const fieldId = useId();
  const noteId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const secretRef = useRef<HTMLDivElement>(null);
  const [answer, setAnswer] = useState("");
  const asked = useRef(false);

  // After a wrong answer, put the cursor back in the field with the answer selected.
  useEffect(() => {
    if (view.phase === "wrong" || view.phase === "needs_answer") inputRef.current?.select();
    if (view.phase === "open" && asked.current) secretRef.current?.querySelector<HTMLElement>("button, a")?.focus();
  }, [view]);

  if (view.phase === "open") {
    return (
      <div ref={secretRef} className="gobj-question-open">
        <Secret code={view.code} url={view.url} onTable={onTable} />
      </div>
    );
  }

  // On the table: the question, and how to get at the answer field. What was typed stays.
  if (onTable) {
    return (
      <div className="gobj-question">
        <p className="gobj-question-text font-hand">{question}</p>
        <p className="gobj-question-label">Pick it up to answer.</p>
      </div>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = answer.trim();
    if (!text) {
      inputRef.current?.focus();
      return;
    }
    asked.current = true;
    void unlocker.unlock(text);
  }

  const message = unlockMessage(view);
  const asking = view.phase === "asking";
  const closed = view.phase === "closed";

  return (
    <form className="gobj-question" onSubmit={submit} noValidate>
      <p className="gobj-question-text font-hand">{question}</p>
      <label htmlFor={fieldId} className="gobj-question-label">
        Your answer, to see the {hasCode ? "code" : "link"}
      </label>
      <div className="gobj-question-row">
        <input
          ref={inputRef}
          id={fieldId}
          className="field gobj-question-field"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          maxLength={40}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          aria-describedby={noteId}
          aria-invalid={view.phase === "wrong" || undefined}
          disabled={closed}
        />
        <button type="submit" className="gobj-paper-btn" disabled={asking || closed} aria-busy={asking || undefined}>
          Open it
        </button>
      </div>
      <p id={noteId} className="gobj-unlock-note" data-tone={view.phase} aria-live="polite">
        {message ?? ""}
      </p>
      {view.phase === "failed" && (
        <button type="button" className="gobj-paper-btn gobj-retry" onClick={() => void unlocker.retry()}>
          Try again
        </button>
      )}
    </form>
  );
}

/* ---------- The code and the link, once revealed ---------- */

function Secret({ code, url, onTable = false }: Revealed & { onTable?: boolean }) {
  const [copy, setCopy] = useState<"idle" | "copied" | "selected">("idle");
  const codeRef = useRef<HTMLParagraphElement>(null);
  const link = url ? safeHttpsUrl(url) : null;

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopy("copied");
    } catch {
      const el = codeRef.current;
      const sel = window.getSelection();
      if (el && sel) {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      setCopy("selected");
    }
    window.setTimeout(() => setCopy("idle"), 2600);
  }

  return (
    <>
      {code && (
        <div className="gobj-secret-code">
          <p ref={codeRef} className="gobj-code">
            {code}
          </p>
          {!onTable && (
            <button type="button" className="gobj-paper-btn" onClick={() => void copyCode()}>
              {copy === "copied" ? "Copied" : "Copy"}
            </button>
          )}
        </div>
      )}
      {link && (
        <div className="gobj-secret-link">
          {!onTable && (
            <a className="btn btn-ink gobj-open" href={link} target="_blank" rel="noopener noreferrer">
              Open link
            </a>
          )}
          <span className="gobj-link-host">{onTable ? `Link to ${linkHost(link)}` : linkHost(link)}</span>
        </div>
      )}
      {copy === "selected" && (
        <p className="gobj-copy-note">Copying didn't work, so the code is selected. Copy it from your menu.</p>
      )}
      <p className="sr-only" aria-live="polite">
        {copy === "copied" ? "Code copied" : copy === "selected" ? "Copying didn't work. The code is selected." : ""}
      </p>
    </>
  );
}

/* ---------- Scratch-off foil ---------- */

type FoilState = "foil" | "clearing" | "gone";

interface ScratchPanelProps {
  /** Printed on the foil. */
  label: string;
  /** True once what is underneath may be shown: the foil then falls away. */
  open: boolean;
  /** Called once the foil is scratched past the threshold (and again only after a new scratch). */
  onThreshold: () => void;
  /** The no-drag way in, for keyboards and reduced motion. Null hides it. */
  button: { label: string; onClick: () => void; busy?: boolean } | null;
  /** A line under the foil: progress or what went wrong. */
  status?: string | null;
  /** The unlock phase the line is about, for its colour. */
  tone?: string;
  /** What is under the foil. */
  children: ReactNode;
}

function ScratchPanel({ label, open, onThreshold, button, status, tone, children }: ScratchPanelProps) {
  const reduce = useReducedMotion();
  const [foil, setFoil] = useState<FoilState>(() => (open ? "gone" : "foil"));
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const secretRef = useRef<HTMLDivElement>(null);
  const grid = useRef<Coverage>(createCoverage(GRID_COLS, GRID_ROWS));
  const stroke = useRef<{ id: number; x: number; y: number; heard: number } | null>(null);
  const passed = useRef(false);
  const byButton = useRef(false);

  const hasFoil = foil !== "gone";

  // Paint the foil to fit, and again whenever the panel changes size.
  useLayoutEffect(() => {
    if (!hasFoil) return;
    const area = areaRef.current;
    const canvas = canvasRef.current;
    if (!area || !canvas) return;
    let painted = { w: 0, h: 0 };
    const paint = () => {
      const w = area.clientWidth;
      const h = area.clientHeight;
      if (w === painted.w && h === painted.h) return;
      painted = { w, h };
      paintFoil(canvas, w, h, label);
      grid.current = createCoverage(GRID_COLS, GRID_ROWS);
      passed.current = false;
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(area);
    // The label is drawn in the page's sans; repaint once it has loaded, if nobody has scratched yet.
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live && grid.current.marked === 0) paintFoil(canvas, painted.w, painted.h, label);
    });
    return () => {
      live = false;
      ro.disconnect();
    };
  }, [hasFoil, label]);

  // The foil falls away once what is under it may be shown.
  useEffect(() => {
    if (!open || foil !== "foil") return;
    stroke.current = null;
    setFoil(reduce ? "gone" : "clearing");
  }, [open, foil, reduce]);

  useEffect(() => {
    if (foil !== "clearing") return;
    const timer = window.setTimeout(() => setFoil("gone"), CLEAR_MS);
    return () => window.clearTimeout(timer);
  }, [foil]);

  useEffect(() => {
    if (foil !== "gone" || !byButton.current) return;
    byButton.current = false;
    secretRef.current?.querySelector<HTMLElement>("button, a")?.focus();
  }, [foil]);

  function onDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (foil !== "foil" || (e.pointerType === "mouse" && e.button !== 0)) return;
    capturePointer(e.currentTarget, e.pointerId);
    const { offsetX: x, offsetY: y } = e.nativeEvent;
    stroke.current = { id: e.pointerId, x, y, heard: 0 };
    scratchTo(e.currentTarget, x, y);
  }

  function onMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const s = stroke.current;
    if (!s || s.id !== e.pointerId) return;
    scratchTo(e.currentTarget, e.nativeEvent.offsetX, e.nativeEvent.offsetY);
  }

  function onUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (stroke.current?.id === e.pointerId) stroke.current = null;
    // Scratching on after a failed try asks again.
    if (passed.current && !open) passed.current = false;
  }

  function scratchTo(canvas: HTMLCanvasElement, x: number, y: number) {
    const s = stroke.current;
    const ctx = canvas.getContext("2d");
    if (!s || !ctx) return;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = COIN * 2;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(x + 0.01, y);
    ctx.stroke();
    // A coin leaves a ragged edge: a few flecks either side of the stroke.
    for (let i = 0; i < 3; i++) {
      const fx = x + (Math.random() - 0.5) * COIN * 2.4;
      const fy = y + (Math.random() - 0.5) * COIN * 2.4;
      ctx.beginPath();
      ctx.arc(fx, fy, 1 + Math.random() * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    const added = scratch(grid.current, s, { x, y }, COIN, canvas.clientWidth, canvas.clientHeight);
    const now = performance.now();
    if (added > 0 && now - s.heard > 110) {
      sfx.tear(0.12);
      s.heard = now;
    }
    s.x = x;
    s.y = y;
    if (!passed.current && isRevealed(grid.current)) {
      passed.current = true;
      byButton.current = false;
      onThreshold();
    }
  }

  const covered = foil === "foil";

  return (
    <div className="gobj-scratch">
      <div ref={areaRef} className="gobj-scratch-area">
        <div ref={secretRef} className="gobj-secret" aria-hidden={covered} inert={covered}>
          {children}
        </div>
        {foil !== "gone" && (
          <canvas
            ref={canvasRef}
            className="gobj-foil"
            data-clearing={foil === "clearing" || undefined}
            aria-hidden
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
        )}
        {foil === "foil" && <span className="gobj-sheen" aria-hidden />}
      </div>
      {covered && (status || button) && (
        <div className="gobj-scratch-foot">
          {button && (
            <button
              type="button"
              className="gobj-paper-btn gobj-reveal"
              disabled={button.busy}
              aria-busy={button.busy || undefined}
              onClick={() => {
                byButton.current = true;
                button.onClick();
              }}
            >
              {button.label}
            </button>
          )}
          <p className="gobj-unlock-note" data-tone={tone} aria-live="polite">
            {status ?? ""}
          </p>
        </div>
      )}
    </div>
  );
}

/** Flat gold foil with a fine printed hatch and the instruction on a clear band. */
function paintFoil(canvas: HTMLCanvasElement, w: number, h: number, label: string) {
  if (!(w > 0) || !(h > 0)) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = FOIL;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = FOIL_PRINT;
  ctx.lineWidth = 1;
  for (let x = -h; x < w + h; x += 6) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + h, 0);
    ctx.stroke();
  }
  ctx.font = `650 15px "Hanken Grotesk Variable", ui-sans-serif, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = FOIL;
  ctx.fillRect(w / 2 - tw / 2 - 10, h / 2 - 13, tw + 20, 26);
  ctx.fillStyle = INK;
  ctx.fillText(label, w / 2, h / 2 + 1);
}
