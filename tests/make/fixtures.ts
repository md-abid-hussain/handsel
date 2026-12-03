import type { Gift, Wrapping } from "../../shared/gift";
import { emptyDraft, type Draft, type TicketDraft } from "../../src/make/draft";

export const WRAPPING: Wrapping = { paper: "stars", ribbon: "cranberry", melody: "lullaby", tune: null };

export const TUNE = {
  scale: "pentatonic" as const,
  root: 67,
  bpm: 96,
  notes: Array.from({ length: 12 }, (_, i) => [i % 5, 1] as [number, 1]),
};

export const KEY_A = "aaaaaaaaaaaaaaaaaaaa";
export const KEY_B = "bbbbbbbbbbbbbbbbbbbb";
export const KEY_V = "vvvvvvvvvvvvvvvvvvvv";

export function ticket(id: string, overrides: Partial<TicketDraft> = {}): TicketDraft {
  return { id, title: "Two seats", detail: "", code: "ABC-123", url: "", when: "", lock: "scratch", question: "", answer: "", ...overrides };
}

/** A draft with names on the tag and nothing else. */
export function named(overrides: Partial<Draft> = {}): Draft {
  return { ...emptyDraft(), to: "Noor", from: "Sam", ...overrides };
}

/** A draft with one of everything in it. */
export function full(overrides: Partial<Draft> = {}): Draft {
  return named({
    letter: { body: "Dear Noor,\n\nThank you.", signoff: "Love, Sam", underline: "Thank you" },
    photosTitle: "This year",
    photos: [
      { id: "p1", key: KEY_A, caption: "The beach" },
      { id: "p2", key: KEY_B, caption: "" },
    ],
    voice: { key: KEY_V, seconds: 12.5 },
    promisesTitle: "Promises",
    promises: ["One breakfast", "A long walk", ""],
    tickets: [ticket("tick1"), ticket("tick2", { lock: "question", question: "Our first coffee?", answer: "Rosa's" })],
    wrapping: { ...WRAPPING, backdrop: "midnight" },
    ...overrides,
  });
}

/** What the server sends back when a draft is finished. */
export function drafted(overrides: Partial<Gift> = {}): Gift {
  return {
    v: 1,
    to: "Noor",
    from: "Sam",
    wrapping: { paper: "dots", ribbon: "navy", melody: "wistful", tune: TUNE },
    objects: [
      { type: "letter", id: "letter1", body: "Dear Noor,\n\nYou hum when you cook.", signoff: "Love, Sam", underline: "You hum" },
      { type: "coupons", id: "coupons1", title: "Good any time", promises: ["A slow breakfast", "An afternoon off", "The last slice"] },
    ],
    ...overrides,
  };
}
