import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "motion/react";
import type { TicketObject } from "../../../shared/gift";
import { sfx } from "../../sound";
import { capturePointer } from "./dom";
import { type Coverage, createCoverage, isRevealed, scratch } from "./logic/coverage";
import { browserMarks, revealKey } from "./logic/marks";
import { linkHost, safeHttpsUrl } from "./logic/paper";
import type { ObjectProps } from "./types";

/** Half the width of the coin's stroke, CSS px. */
const COIN = 15;
const GRID_COLS = 16;
const GRID_ROWS = 6;
/** How long the last of the foil takes to fall away. */
const CLEAR_MS = 420;

const FOIL = "#EFA72B";
const FOIL_PRINT = "#D48E17";
const INK = "#1B1A17";

export function Ticket({ object, gift, preview, onEvent }: ObjectProps<TicketObject>) {
  const titleId = useId();
  const url = safeHttpsUrl(object.url);
  const code = object.code.trim();
  const hidden = Boolean(code || url);

  return (
    <div className="gobj-ticket-wrap" data-preview={preview || undefined}>
      <article className="gobj-ticket" aria-labelledby={titleId}>
        <div className="gobj-ticket-main">
          <h2 id={titleId} className="font-display">
            {object.title}
          </h2>
          {object.detail && <p className="gobj-ticket-detail">{object.detail}</p>}
          {hidden &&
            (preview ? (
              <div className="gobj-foil-preview" aria-label="Code and link hidden under scratch-off foil" role="img">
                <span>Scratch to reveal</span>
              </div>
            ) : (
              <ScratchPanel
                objectId={object.id}
                code={code}
                url={url}
                onReveal={() => onEvent?.({ objectId: object.id, kind: "reveal" })}
              />
            ))}
        </div>
        <div className="gobj-ticket-stub">
          <span className="font-display">{object.when || `For ${gift.to}`}</span>
        </div>
      </article>
    </div>
  );
}

type FoilState = "foil" | "clearing" | "gone";

function ScratchPanel({
  objectId,
  code,
  url,
  onReveal,
}: {
  objectId: string;
  code: string;
  url: string | null;
  onReveal: () => void;
}) {
  const reduce = useReducedMotion();
  const marks = browserMarks();
  const [foil, setFoil] = useState<FoilState>(() => (marks.has(revealKey(objectId)) ? "gone" : "foil"));
  const [copy, setCopy] = useState<"idle" | "copied" | "selected">("idle");
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const secretRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLParagraphElement>(null);
  const grid = useRef<Coverage>(createCoverage(GRID_COLS, GRID_ROWS));
  const stroke = useRef<{ id: number; x: number; y: number; heard: number } | null>(null);
  const focusAfter = useRef(false);
  const label = code ? "Scratch to see the code" : "Scratch to see the link";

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

  useEffect(() => {
    if (foil !== "gone" || !focusAfter.current) return;
    focusAfter.current = false;
    secretRef.current?.querySelector<HTMLElement>("button, a")?.focus();
  }, [foil]);

  function reveal(byButton: boolean) {
    if (foil !== "foil") return;
    stroke.current = null;
    marks.mark(revealKey(objectId));
    sfx.pop();
    onReveal();
    focusAfter.current = byButton;
    if (reduce) {
      setFoil("gone");
      return;
    }
    setFoil("clearing");
    window.setTimeout(() => setFoil("gone"), CLEAR_MS);
  }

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
    if (isRevealed(grid.current)) reveal(false);
  }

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

  const covered = foil === "foil";

  return (
    <div className="gobj-scratch">
      <div ref={areaRef} className="gobj-scratch-area">
        <div ref={secretRef} className="gobj-secret" aria-hidden={covered} inert={covered}>
          {code && (
            <div className="gobj-secret-code">
              <p ref={codeRef} className="gobj-code">
                {code}
              </p>
              <button type="button" className="gobj-paper-btn" onClick={() => void copyCode()}>
                {copy === "copied" ? "Copied" : "Copy"}
              </button>
            </div>
          )}
          {url && (
            <div className="gobj-secret-link">
              <a className="btn btn-ink gobj-open" href={url} target="_blank" rel="noopener noreferrer">
                Open link
              </a>
              <span className="gobj-host">{linkHost(url)}</span>
            </div>
          )}
          {copy === "selected" && (
            <p className="gobj-copy-note">Copying didn't work, so the code is selected. Copy it from your menu.</p>
          )}
          <p className="sr-only" aria-live="polite">
            {copy === "copied" ? "Code copied" : copy === "selected" ? "Copying didn't work. The code is selected." : ""}
          </p>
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
      {covered && (
        <button type="button" className="gobj-paper-btn gobj-reveal" onClick={() => reveal(true)}>
          {code ? "Reveal the code" : "Reveal the link"}
        </button>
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
