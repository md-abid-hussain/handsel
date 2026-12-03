/**
 * Finger, pen or mouse on the paper → stroke points. One pointer at a time,
 * captured for the whole drag, with coalesced events so fast rips keep their
 * shape.
 */
import type { TearInputHandlers } from "./contract";
import { PointSampler } from "./sampler";
import { INPUT } from "./tuning";

/** Monotonic across every attach in this page, so re-attaching never reuses an id. */
let lastStrokeId = 0;

/**
 * Makes sure later stroke ids are above `maxUsed` — call it with the highest
 * stroke id in a room's log after a reload, so new strokes never collide.
 */
export function reserveStrokeIds(maxUsed: number): void {
  if (Number.isFinite(maxUsed) && maxUsed > lastStrokeId) lastStrokeId = Math.floor(maxUsed);
}

export function attachTearInput(el: HTMLElement, handlers: TearInputHandlers): () => void {
  const previousTouchAction = el.style.touchAction;
  el.style.touchAction = "none";

  const sampler = new PointSampler(INPUT.minDistance);
  let pointer: number | null = null;
  let stroke = 0;
  let left = 0;
  let top = 0;
  let width = 1;
  let height = 1;

  const nx = (clientX: number) => Math.min(1, Math.max(0, (clientX - left) / width));
  const ny = (clientY: number) => Math.min(1, Math.max(0, (clientY - top) / height));

  const down = (e: PointerEvent) => {
    if (pointer !== null || !e.isPrimary) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const rect = el.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return;
    left = rect.left;
    top = rect.top;
    width = rect.width;
    height = rect.height;
    pointer = e.pointerId;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Capture can fail for synthetic events; the stroke still works without it.
    }
    // Stops text selection and drag-and-drop starting under a mouse.
    if (e.pointerType === "mouse") e.preventDefault();
    stroke = ++lastStrokeId;
    handlers.onStart(stroke);
    const x = nx(e.clientX);
    const y = ny(e.clientY);
    sampler.start(x, y, height / width);
    handlers.onPoints(stroke, [x, y]);
  };

  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    let out: number[] | null = null;
    const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : null;
    if (events && events.length > 0) {
      for (const c of events) out = sample(c.clientX, c.clientY, out);
    } else {
      out = sample(e.clientX, e.clientY, out);
    }
    if (out) handlers.onPoints(stroke, out);
  };

  const sample = (clientX: number, clientY: number, out: number[] | null): number[] | null => {
    const x = nx(clientX);
    const y = ny(clientY);
    if (!sampler.accept(x, y)) return out;
    const list = out ?? [];
    list.push(x, y);
    return list;
  };

  const finish = () => {
    if (pointer === null) return;
    const id = pointer;
    pointer = null;
    try {
      if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    } catch {
      // Already released.
    }
    handlers.onEnd(stroke);
  };

  const up = (e: PointerEvent) => {
    if (e.pointerId === pointer) finish();
  };

  // A long press must not open a context menu mid-tear.
  const menu = (e: Event) => {
    if (pointer !== null) e.preventDefault();
  };

  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("pointerleave", up);
  el.addEventListener("lostpointercapture", up);
  el.addEventListener("contextmenu", menu);

  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", up);
    el.removeEventListener("pointerleave", up);
    el.removeEventListener("lostpointercapture", up);
    el.removeEventListener("contextmenu", menu);
    finish();
    el.style.touchAction = previousTouchAction;
  };
}
