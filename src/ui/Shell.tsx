import type { ReactNode } from "react";
import { navigate, paths, useRoute } from "../lib/router";
import { toggleMuted, useMuted } from "../sound";
import { Logo } from "./Logo";

/**
 * Grows a small control's tap area to at least 44 px each way (14 px above
 * and below, 12 px to the sides) without changing how it looks or how the
 * page is laid out. For controls 16 to 20 px tall, such as text links.
 */
export const TAP_AREA = "relative after:absolute after:-inset-x-3 after:-inset-y-3.5 after:content-['']";

interface ShellProps {
  /** Shown at the right of the top bar, e.g. who is watching. */
  aside?: ReactNode;
  children: ReactNode;
}

/** The table every screen sits on, with the Handsel logo and the sound switch. */
export function Shell({ aside, children }: ShellProps) {
  const muted = useMuted();
  const route = useRoute();
  // A way back to gifts already sent, for returning senders too; never on a recipient's page, where the gift is the point.
  const showSent = route.name !== "open" && route.name !== "sent";
  return (
    <div className="scene flex flex-col">
      {/* The top bar: a shade darker than the table it sits on, across the whole width, like the bar of buttons at the foot of the make steps. */}
      <div className="border-b border-cream/[0.08] bg-[color-mix(in_oklab,var(--color-felt-deep)_55%,transparent)] pt-[env(safe-area-inset-top)] shadow-[0_10px_24px_-18px_rgb(0_0_0/0.7)]">
        <header className="mx-auto flex w-full max-w-[calc(var(--page-wide)+2*var(--page-gutter))] items-center justify-between gap-3 px-[var(--page-gutter)] py-3">
          <a
            href="/"
            onClick={(event) => {
              event.preventDefault();
              navigate("/");
            }}
            className={`${TAP_AREA} block no-underline`}
          >
            {/* The tagline beside the name from tablet width; on a phone the bar is full with its two controls. */}
            <Logo size={30} tone="felt" tagline="beside" lively className="max-md:hidden" />
            <Logo size={30} tone="felt" lively className="md:hidden" />
          </a>
          <div className="flex items-center gap-4">
            {aside}
            {showSent && (
              <a
                href={paths.sent}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                  event.preventDefault();
                  navigate(paths.sent);
                }}
                className={`${TAP_AREA} text-sm font-semibold text-cream/80 underline decoration-cream/35 decoration-[1.5px] underline-offset-[3px] hover:text-cream hover:decoration-cream`}
              >
                <span className="sm:hidden">Sent gifts</span>
                <span className="hidden sm:inline">Gifts you've sent</span>
              </a>
            )}
            <button
              type="button"
              onClick={toggleMuted}
              aria-pressed={muted}
              // 32 px tall to look at; the tap area reaches 44.
              className="relative rounded-full px-3 py-1.5 text-sm font-medium text-cream/80 ring-1 ring-cream/30 after:absolute after:-inset-x-1 after:-inset-y-1.5 after:content-[''] hover:text-cream"
            >
              {muted ? "Sound off" : "Sound on"}
            </button>
          </div>
        </header>
      </div>
      <main className="flex flex-1 flex-col items-center px-[var(--page-gutter)] pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-6">
        {children}
      </main>
    </div>
  );
}
