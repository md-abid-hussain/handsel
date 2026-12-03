import { useSyncExternalStore } from "react";
import { MELODIES, createMusicBox, createPaperSfx, setMuted, unlockAudio } from "./audio";

/** One music box and one set of effects for the whole app. */
export const musicBox = createMusicBox();
export const sfx = createPaperSfx();

const first = MELODIES[0];
if (first) musicBox.setMelody(first);

const KEY = "tear-here:muted";
const listeners = new Set<() => void>();
let muted = false;

function readStored(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** Browsers only start audio inside a user gesture, so unlock on the first one. */
export function armAudio() {
  muted = readStored();
  setMuted(muted);
  const unlock = () => void unlockAudio();
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
}

export function toggleMuted() {
  muted = !muted;
  setMuted(muted);
  try {
    window.localStorage.setItem(KEY, muted ? "1" : "0");
  } catch {
    // Private mode: the choice just lasts for this visit.
  }
  for (const l of listeners) l();
}

export function useMuted(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => muted,
  );
}
