/**
 * Keeps the draft in sessionStorage so a reload or the back button never
 * loses work. A box being edited may be briefly invalid (an empty promise,
 * say), so stored text is checked for shape only, not for length.
 */
import { z } from "zod";
import { BACKDROP_IDS, GENERATE_STEPS, MELODY_IDS, PAPER_IDS, REROLL_TARGETS, RIBBON_IDS, Tune } from "../../shared/gift";
import { STAGES, settleAfterLoad, type Draft } from "./draft";

export const DRAFT_KEY = "tear-here:make-draft";

/** The part of the Storage interface used here, so tests can pass a fake. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const id = z.string();
const str = z.string();

const LooseObject = z.discriminatedUnion("type", [
  z.object({ type: z.literal("letter"), id, body: str, signoff: str, underline: str.optional() }),
  z.object({ type: z.literal("coupons"), id, title: str, promises: z.array(str) }),
  z.object({ type: z.literal("musicbox"), id, title: str }),
  z.looseObject({ type: z.literal("ticket"), id, title: str, detail: str, code: str, url: str, when: str }),
  z.object({ type: z.literal("photos"), id, title: str, photos: z.array(z.object({ key: str, caption: str })) }),
  z.object({ type: z.literal("voice"), id, title: str, key: str, seconds: z.number() }),
]);

const LooseWrapping = z.object({
  paper: z.enum(PAPER_IDS),
  ribbon: z.enum(RIBBON_IDS),
  melody: z.enum(MELODY_IDS),
  tune: Tune.nullable(),
  backdrop: z.enum(BACKDROP_IDS).optional(),
});

const LooseGift = z.object({
  v: z.literal(1),
  to: str,
  from: str,
  wrapping: LooseWrapping,
  objects: z.array(LooseObject),
});

const StreamError = z.object({
  code: z.enum(["bad_request", "declined", "rate_limited", "unavailable", "dropped"]),
  message: str,
});

const StepStatus = z.enum(["waiting", "started", "done"]);

const StoredDraft = z.object({
  v: z.literal(1),
  stage: z.enum(STAGES),
  inputs: z.object({ to: str, from: str, about: str }),
  build: z
    .object({
      steps: z.object(Object.fromEntries(GENERATE_STEPS.map((s) => [s, StepStatus])) as Record<
        (typeof GENERATE_STEPS)[number],
        typeof StepStatus
      >),
      letter: str,
      wrapping: LooseWrapping.nullable(),
      objects: z.array(LooseObject),
      status: z.enum(["running", "done", "error", "stopped"]),
      error: StreamError.nullable(),
      source: z.enum(["model", "template"]).nullable(),
    })
    .nullable(),
  gift: LooseGift.nullable(),
  rerollsUsed: z.number().int().min(0),
  reroll: z
    .object({
      target: z.enum(REROLL_TARGETS),
      status: z.enum(["running", "error"]),
      letter: str,
      counted: z.boolean(),
      error: StreamError.nullable(),
    })
    .nullable(),
  removed: z.object({ object: LooseObject, index: z.number().int().min(0) }).nullable(),
  sentId: str.nullable(),
  spareTune: Tune.nullable().optional(),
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
