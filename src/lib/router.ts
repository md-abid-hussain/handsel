import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { ROOM_ID_PATTERN } from "../../shared/protocol";

export type Route =
  | { name: "home" }
  | { name: "make" }
  | { name: "sent" }
  | { name: "open"; id: string }
  | { name: "watch"; id: string }
  | { name: "missing" };

function parse(pathname: string): Route {
  if (pathname === "/" || pathname === "") return { name: "home" };
  if (pathname === "/make" || pathname === "/make/") return { name: "make" };
  if (pathname === "/sent" || pathname === "/sent/") return { name: "sent" };
  const match = /^\/(g|w)\/([^/]+)\/?$/.exec(pathname);
  const kind = match?.[1];
  const id = match?.[2];
  if (kind && id && ROOM_ID_PATTERN.test(id)) {
    return kind === "g" ? { name: "open", id } : { name: "watch", id };
  }
  return { name: "missing" };
}

const listeners = new Set<() => void>();
let current: Route = typeof window === "undefined" ? { name: "home" } : parse(window.location.pathname);

/** The page an address shows: the same page means nothing to change, and nothing to animate. */
function pageOf(route: Route, pathname: string): string {
  if (route.name === "open" || route.name === "watch") return `${route.name}:${route.id}`;
  return route.name === "missing" ? `missing:${pathname}` : route.name;
}
let currentPage = typeof window === "undefined" ? "home" : pageOf(current, window.location.pathname);

type StartViewTransition = (update: () => void) => { finished: Promise<void> };

/**
 * Shows the page for the address now in the bar. A new page cross-fades in
 * over the old one where the browser can do that (the View Transitions API),
 * quickly, and not at all for someone who asked for less motion. Moving
 * between the make flow's steps keeps the page, so it is left to the steps.
 */
function refresh() {
  const pathname = window.location.pathname;
  const next = parse(pathname);
  const page = pageOf(next, pathname);
  if (page === currentPage) return;
  const update = () => {
    current = next;
    currentPage = page;
    for (const l of listeners) l();
  };
  const root = document.documentElement;
  const start = (document as unknown as { startViewTransition?: StartViewTransition }).startViewTransition;
  // A table being changed has its own transition running; let it finish undisturbed.
  if (!start || window.matchMedia("(prefers-reduced-motion: reduce)").matches || root.classList.contains("backdrop-reveal")) {
    update();
    return;
  }
  root.classList.add("page-turn");
  try {
    const turn = start.call(document, () => flushSync(update));
    const done = () => root.classList.remove("page-turn");
    void turn.finished.finally(done);
    // A page out of sight may never finish its transition; the class must not outlive it.
    window.setTimeout(done, 1000);
  } catch {
    root.classList.remove("page-turn");
    update();
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", refresh);
}

export function navigate(path: string) {
  window.history.pushState(null, "", path);
  refresh();
}

export function useRoute(): Route {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

export const paths = {
  make: "/make",
  /** Gifts sent from this browser. */
  sent: "/sent",
  open: (id: string) => `/g/${id}`,
  watch: (id: string) => `/w/${id}`,
};
