/** Keeps a drag going when the finger slides off. Never throws: a pointer that is already gone is fine. */
export function capturePointer(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // The pointer ended before we could capture it.
  }
}
