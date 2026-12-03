import type { ReactNode } from "react";
import { navigate } from "../lib/router";
import { toggleMuted, useMuted } from "../sound";

interface ShellProps {
  /** Shown at the right of the top bar, e.g. who is watching. */
  aside?: ReactNode;
  children: ReactNode;
}

/** The table every screen sits on, with the wordmark and the sound switch. */
export function Shell({ aside, children }: ShellProps) {
  const muted = useMuted();
  return (
    <div className="scene flex flex-col">
      <header className="flex items-center justify-between gap-3 px-5 pt-[max(1rem,env(safe-area-inset-top))]">
        <a
          href="/"
          onClick={(event) => {
            event.preventDefault();
            navigate("/");
          }}
          className="font-display text-xl leading-none text-cream no-underline"
        >
          Tear Here
        </a>
        <div className="flex items-center gap-3">
          {aside}
          <button
            type="button"
            onClick={toggleMuted}
            aria-pressed={muted}
            className="rounded-full px-3 py-1.5 text-sm font-medium text-cream/80 ring-1 ring-cream/30 hover:text-cream"
          >
            {muted ? "Sound off" : "Sound on"}
          </button>
        </div>
      </header>
      <main className="flex flex-1 flex-col items-center px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {children}
      </main>
    </div>
  );
}
