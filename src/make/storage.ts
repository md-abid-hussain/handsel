/**
 * Keeps the draft in sessionStorage so a reload or the back button never
 * loses work, uploaded photos and the voice note included (their keys are
 * kept; the files are already on the server). Text is checked for shape
 * only, since a box being written may be briefly invalid.
 */
import { z } from "zod";
import { BACKDROP_IDS, GIFT_LIMITS, MELODY_IDS, PAPER_IDS, RIBBON_IDS, Tune } from "../../shared/gift";
import { STEPS, settleAfterLoad, type Draft } from "./draft";

export const DRAFT_KEY = "tear-here:make-draft";

/** The part of the Storage interface used here, so tests can pass a fake. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const str = z.string();
const Letter = z.object({ body: str, signoff: str, underline: str });

const StreamError = z.object({
  code: z.enum(["bad_request", "declined", "rate_limited", "unavailable", "dropped"]),
  message: str,
});

const StoredDraft = z.object({
  v: z.literal(2),
  step: z.enum(STEPS),
  to: str,
  from: str,
  about: str,
  letter: Letter,
  letterBefore: Letter.nullable(),
  photosTitle: str,
  photos: z.array(z.object({ id: str, key: str, caption: str })),
  voiceTitle: str,
  voice: z.object({ key: str, seconds: z.number() }).nullable(),
  promisesTitle: str,
  promises: z.array(str).min(1).max(8),
  tickets: z.array(
    z.object({
      id: str,
      title: str,
      detail: str,
      code: str,
      url: str,
      when: str,
      lock: z.enum(["scratch", "question"]),
      question: str,
      answer: str,
    }),
  ),
  wrapping: z.object({
    paper: z.enum(PAPER_IDS),
    ribbon: z.enum(RIBBON_IDS),
    melody: z.enum(MELODY_IDS),
    tune: Tune.nullable(),
    backdrop: z.enum(BACKDROP_IDS).optional(),
  }),
  wrappingChosen: z.boolean(),
  ribbonChosen: z.boolean().default(false),
  spareTune: Tune.nullable(),
  openAt: str,
  openLimit: z.number().int().min(1).max(GIFT_LIMITS.openLimitMax).nullable().default(null),
  drafting: z
    .object({ target: z.enum(["letter", "promises"]), status: z.enum(["running", "error"]), letter: str, error: StreamError.nullable() })
    .nullable(),
  draftsUsed: z.number().int().min(0),
  usedAi: z.boolean(),
  letterDrafted: z.boolean().default(false),
  sentId: str.nullable(),
});

export function loadDraft(storage: DraftStorage | null): Draft | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = StoredDraft.safeParse(JSON.parse(raw));
    return parsed.success ? settleAfterLoad(parsed.data as Draft) : null;
  } catch {
    return null;
  }
}

export function saveDraft(storage: DraftStorage | null, draft: Draft): void {
  if (!storage) return;
  try {
    storage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Full or blocked storage: the draft just lasts as long as the page.
  }
}

export function clearDraft(storage: DraftStorage | null): void {
  try {
    storage?.removeItem(DRAFT_KEY);
  } catch {
    // Nothing to do.
  }
}

/** The browser's sessionStorage, or null where there is none or it is blocked. */
export function sessionStore(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}
