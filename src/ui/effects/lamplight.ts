import { type RefObject, useEffect } from "react";

const LIT = "[data-lamplit]";

/**
 * A soft pool of lamplight that follows the cursor across the paper inside
 * `root`: any element marked `data-lamplit` gets `--lamp-x` and `--lamp-y`
 * (px from its own corner) and `data-lamp="on"` while the cursor is over it.
 * The look is in effects.css. Mouse and trackpad only.
 */
export function useLamplight(root: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const el = root.current;
    if (!el || !enabled) return;
    let lit: HTMLElement | null = null;
    let frame = 0;
    let last: PointerEvent | null = null;

    const off = () => {
      if (lit) delete lit.dataset.lamp;
      lit = null;
    };
    const paint = () => {
      frame = 0;
      const event = last;
      if (!event) return;
      const sheet = (event.target as Element | null)?.closest?.<HTMLElement>(LIT) ?? null;
      if (sheet !== lit) off();
      if (!sheet || !el.contains(sheet)) return;
      const box = sheet.getBoundingClientRect();
      sheet.style.setProperty("--lamp-x", `${Math.round(event.clientX - box.left)}px`);
      sheet.style.setProperty("--lamp-y", `${Math.round(event.clientY - box.top)}px`);
      sheet.dataset.lamp = "on";
      lit = sheet;
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      last = event;
      frame ||= requestAnimationFrame(paint);
    };
    const leave = () => {
      last = null;
      off();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      if (frame) cancelAnimationFrame(frame);
      off();
    };
  }, [root, enabled]);
}
