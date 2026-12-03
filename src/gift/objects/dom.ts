/** Keeps a drag going when the finger slides off. Never throws: a pointer that is already gone is fine. */
export function capturePointer(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // The pointer ended before we could capture it.
  }
}

/**
 * Sent (synchronously) to every `[data-measure]` element in an object when
 * the table has just changed its width: anything that sizes itself from
 * script measures again before the table reads its height.
 */
export const MEASURE_EVENT = "gobj:measure";

export function askToMeasure(root: Element): void {
  for (const el of Array.from(root.querySelectorAll("[data-measure]"))) el.dispatchEvent(new Event(MEASURE_EVENT));
}
