/**
 * The table a gift sits on. Each backdrop is a set of colours in
 * backdrops.css, switched by a `data-backdrop` attribute. The attribute goes
 * on the page's root element, so the body and every `.scene` follow; the
 * same rules also match a `.scene` that carries the attribute itself.
 *
 * No CSS is imported here, so this file runs in Node tests. Import
 * `src/ui/effects` (or backdrops.css directly) to get the colours.
 */
import { useEffect } from "react";
import { BACKDROP_IDS, type BackdropId } from "../../../shared/gift";

export const DEFAULT_BACKDROP: BackdropId = "evergreen";

export const BACKDROP_NAME: Record<BackdropId, string> = {
  evergreen: "Evergreen felt",
  midnight: "Midnight",
  cranberry: "Cranberry felt",
  oak: "Charcoal felt",
};

/** Any value as a backdrop: unknown or missing means the default. */
export function backdropOrDefault(value: unknown): BackdropId {
  return BACKDROP_IDS.find((id) => id === value) ?? DEFAULT_BACKDROP;
}

/** Puts the page on this backdrop at once. Missing or unknown means evergreen. */
export function applyBackdrop(id?: BackdropId | null): void {
  if (typeof document === "undefined") return;
  const backdrop = backdropOrDefault(id);
  const root = document.documentElement;
  if (backdrop === DEFAULT_BACKDROP) delete root.dataset.backdrop;
  else root.dataset.backdrop = backdrop;
}

/** Keeps the page on this backdrop while the component is mounted, and puts evergreen back after. */
export function useBackdrop(id?: BackdropId | null): void {
  useEffect(() => {
    applyBackdrop(id);
  }, [id]);
  useEffect(() => () => applyBackdrop(DEFAULT_BACKDROP), []);
}

/** How far a circle centred on (x, y) must grow to cover a width by height page. */
export function revealRadius(x: number, y: number, width: number, height: number): number {
  return Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
}

interface ViewTransitionLike {
  ready: Promise<unknown>;
  finished: Promise<unknown>;
}

type StartViewTransition = (update: () => void) => ViewTransitionLike;

const REVEAL_CLASS = "backdrop-reveal";
const REVEAL_MS = 620;

/**
 * Changes the backdrop with the new table spreading in a circle from a point
 * on screen (the control that was pressed). Where the View Transitions API
 * is missing, or the person prefers less motion, it simply changes.
 *
 * `update` runs at the moment of the change, for anything else that must
 * change with it. It must be synchronous (wrap a React update in flushSync).
 */
export function revealBackdrop(id: BackdropId, origin: { x: number; y: number }, update?: () => void): void {
  const change = () => {
    applyBackdrop(id);
    update?.();
  };
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const start = (document as unknown as { startViewTransition?: StartViewTransition }).startViewTransition;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!start || still || root.classList.contains(REVEAL_CLASS)) {
    change();
    return;
  }

  root.classList.add(REVEAL_CLASS);
  const done = () => root.classList.remove(REVEAL_CLASS);
  let transition: ViewTransitionLike;
  try {
    transition = start.call(document, change);
  } catch {
    done();
    change();
    return;
  }
  const radius = revealRadius(origin.x, origin.y, window.innerWidth, window.innerHeight);
  transition.ready
    .then(() => {
      root.animate(
        {
          clipPath: [
            `circle(0px at ${origin.x}px ${origin.y}px)`,
            `circle(${Math.ceil(radius)}px at ${origin.x}px ${origin.y}px)`,
          ],
        },
        { duration: REVEAL_MS, easing: "cubic-bezier(0.3, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    })
    .catch(() => {
      // The transition was skipped; the change itself still happened.
    });
  transition.finished.then(done, done);
}

/** The middle of an element, for `revealBackdrop`'s origin. */
export function centreOf(element: Element): { x: number; y: number } {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}
