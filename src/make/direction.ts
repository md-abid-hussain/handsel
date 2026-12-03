/**
 * Direction-aware feedback for the pickers on the wrapping step: a soft wash
 * slides into an option from the side the pointer came in by, and slides out
 * the side it left by. Keyboard focus does the same, coming in from the
 * option focus left and going out towards the one it moves to. The idea is
 * the "direction aware hover" from Aceternity; this is our own code.
 *
 * Nothing re-renders: the handlers set data attributes on the option, and
 * the CSS in make.css (.mk-wash) does the moving.
 */
import type { FocusEvent, PointerEvent } from "react";

export type Side = "top" | "right" | "bottom" | "left";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The edge of a box nearest a point, judged in proportion to the box's shape. */
export function sideOf(box: Box, x: number, y: number): Side {
  const dx = (x - (box.left + box.width / 2)) / Math.max(1, box.width / 2);
  const dy = (y - (box.top + box.height / 2)) / Math.max(1, box.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "top" : "bottom";
}

/** Moving along a row of options from one to another: the side of `at` that faces `other`. */
export function sideFacing(at: number, other: number | null): Side {
  if (other === null || other === at) return "bottom";
  return other < at ? "left" : "right";
}

/** Shows (or hides) the wash on an option, sliding through the given side. */
export function slide(option: HTMLElement, side: Side, over: boolean): void {
  if (over) {
    // Put the wash just outside the side it comes in by, without moving, then bring it in.
    option.dataset.instant = "";
    option.dataset.from = side;
    delete option.dataset.over;
    void option.offsetWidth;
    delete option.dataset.instant;
    option.dataset.over = "";
  } else {
    option.dataset.from = side;
    delete option.dataset.over;
  }
}

function indexOf(el: Element | null): number | null {
  const option = el?.closest<HTMLElement>("[data-option]");
  const value = option ? Number(option.dataset.option) : NaN;
  return Number.isFinite(value) ? value : null;
}

/** Whether two elements are options in the same picker. */
function samePicker(a: Element, b: Element | null): boolean {
  if (!b) return false;
  const group = a.closest("fieldset");
  return group !== null && group === b.closest("fieldset");
}

/** Spread onto each option (a label holding its radio). `index` is its place in the row. */
export function directional(index: number) {
  return {
    "data-option": index,
    onPointerEnter(event: PointerEvent<HTMLElement>) {
      if (event.pointerType === "touch") return;
      slide(event.currentTarget, sideOf(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY), true);
    },
    onPointerLeave(event: PointerEvent<HTMLElement>) {
      const option = event.currentTarget;
      if (event.pointerType === "touch" || option.dataset.over === undefined) return;
      // Keyboard focus keeps its wash when the pointer passes by.
      if (option.querySelector(":focus-visible")) return;
      slide(option, sideOf(option.getBoundingClientRect(), event.clientX, event.clientY), false);
    },
    onFocus(event: FocusEvent<HTMLElement>) {
      if (!(event.target instanceof HTMLElement) || !event.target.matches(":focus-visible")) return;
      const came = samePicker(event.currentTarget, event.relatedTarget as Element | null) ? indexOf(event.relatedTarget as Element) : null;
      slide(event.currentTarget, sideFacing(index, came), true);
    },
    onBlur(event: FocusEvent<HTMLElement>) {
      const option = event.currentTarget;
      if (option.dataset.over === undefined || option.matches(":hover")) return;
      const going = samePicker(option, event.relatedTarget as Element | null) ? indexOf(event.relatedTarget as Element) : null;
      slide(option, sideFacing(index, going), false);
    },
  };
}
