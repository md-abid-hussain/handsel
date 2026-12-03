import type { CouponsObject, Gift, GiftObject, LetterObject, MusicBoxObject, TicketObject, Wrapping } from "../../shared/gift";
import { emptyBuild, emptyDraft, type Draft } from "../../src/make/draft";

export const WRAPPING: Wrapping = { paper: "stars", ribbon: "cranberry", melody: "lullaby", tune: null };

export const TUNE = {
  scale: "pentatonic" as const,
  root: 67,
  bpm: 96,
  notes: Array.from({ length: 12 }, (_, i) => [i % 5, 1] as [number, 1]),
};

export const LETTER: LetterObject = { type: "letter", id: "letter1", body: "Dear Noor,\n\nThank you.", signoff: "Love, Sam" };
export const COUPONS: CouponsObject = {
  type: "coupons",
  id: "coupons1",
  title: "Promises",
  promises: ["One breakfast", "A long walk", "The last slice"],
};
export const MUSICBOX: MusicBoxObject = { type: "musicbox", id: "musicbox1", title: "Noor's tune" };

export function gift(overrides: Partial<Gift> = {}): Gift {
  return { v: 1, to: "Noor", from: "Sam", wrapping: WRAPPING, objects: [LETTER, COUPONS, MUSICBOX], ...overrides };
}

export function ticket(id: string, overrides: Partial<TicketObject> = {}): GiftObject {
  return { type: "ticket", id, title: "Two seats", detail: "", code: "ABC", url: "", when: "", ...overrides };
}

/** A draft in the edit stage with a finished box. */
export function editing(overrides: Partial<Draft> = {}): Draft {
  return {
    ...emptyDraft(),
    stage: "edit",
    inputs: { to: "Noor", from: "Sam", about: "My sister, moved to Glasgow." },
    build: { ...emptyBuild(), status: "done" },
    gift: gift(),
    ...overrides,
  };
}
