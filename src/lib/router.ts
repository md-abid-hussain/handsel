import { useSyncExternalStore } from "react";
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

function refresh() {
  current = parse(window.location.pathname);
  for (const l of listeners) l();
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
