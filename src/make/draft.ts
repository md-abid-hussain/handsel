/**
 * The giver's draft: everything they have put in the box so far, which step
 * they are on, and a letter being drafted for them if they asked for one.
 * Everything here is pure so it can be tested without a browser.
 */
import {
  BACKDROP_IDS,
  GIFT_LIMITS,
  MELODY_IDS,
  PAPER_IDS,
  RIBBON_IDS,
  type BackdropId,
  type GenerateErrorCode,
  type GenerateEvent,
  type Gift,
  type GiftObject,
  type MelodyId,
  type PaperId,
  type RibbonId,
  type Tune,
  type Wrapping,
} from "../../shared/gift";
import { RIBBONS } from "../../shared/gift";
import { PAPERS } from "../tear/papers";

/** The pages of the flow, in order. */
export const STEPS = ["who", "letter", "photos", "voice", "promises", "present", "wrapping", "send"] as const;
export type Step = (typeof STEPS)[number];

/** `dropped`: the connection ended before the server said it was done. */
export type StreamErrorCode = GenerateErrorCode | "dropped";

export interface StreamError {
  code: StreamErrorCode;
  message: string;
}

export interface LetterDraft {
  body: string;
  signoff: string;
  /** Words in the body to underline by hand, or "". */
  underline: string;
}

export interface PhotoDraft {
  /** Local id, for lists and reordering. */
  id: string;
  /** Key the upload endpoint returned. */
  key: string;
  caption: string;
}

export interface VoiceDraft {
  key: string;
  seconds: number;
}

export type LockKind = "scratch" | "question";

export interface TicketDraft {
  id: string;
  title: string;
  detail: string;
  code: string;
  url: string;
  when: string;
  lock: LockKind;
  question: string;
  /** Sent beside the gift when it is saved, never inside it. */
  answer: string;
}

/** What a run of "Draft it for me" fills in: the letter (and anything still empty), or only the promises. */
export type DraftTarget = "letter" | "promises";

export interface Drafting {
  target: DraftTarget;
  status: "running" | "error";
  /** The letter so far, as it is written. */
  letter: string;
  error: StreamError | null;
}

export interface Draft {
  v: 2;
  step: Step;
  to: string;
  from: string;
  /** A few words about the person, only used if a draft is asked for. */
  about: string;
  letter: LetterDraft;
  /** The letter as it was before the last draft replaced it, so it can be put back. */
  letterBefore: LetterDraft | null;
  photosTitle: string;
  photos: PhotoDraft[];
  voiceTitle: string;
  voice: VoiceDraft | null;
  promisesTitle: string;
  promises: string[];
  tickets: TicketDraft[];
  wrapping: Wrapping;
  /** True once the giver has picked paper, ribbon or tune themselves, so a draft no longer changes them. */
  wrappingChosen: boolean;
  /** True once the giver has picked the ribbon themselves, so it is never moved for them. */
  ribbonChosen: boolean;
  /** A drafted tune kept aside while a ready-made melody is tried. */
  spareTune: Tune | null;
  /** "" or a local date and time, "YYYY-MM-DDTHH:mm": the box stays shut until then. */
  openAt: string;
  /** How many browsers may open it (Gift.openLimit), or null for anyone with the link. */
  openLimit: number | null;
  drafting: Drafting | null;
  draftsUsed: number;
  /** True once anything in the box came from a draft, for the privacy note. */
  usedAi: boolean;
  /** True once a letter has been drafted for this box, whatever became of it. */
  letterDrafted: boolean;
  /** Set once the box has been saved and has a link. */
  sentId: string | null;
}

/** The heading on the promises when the giver leaves it blank; shown as the field's placeholder. */
export const PROMISES_TITLE = "A few promises";

/** The choices offered for how many people may open a gift. */
export const OPEN_LIMITS = [1, 2, 3, 5, 10] as const;

export function isOpenLimit(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= GIFT_LIMITS.openLimitMax;
}

/** Drafts one box may ask for. Each one costs money, so there is a ceiling. */
export const DRAFTS_MAX = 3;

export const DEFAULT_WRAPPING: Wrapping = { paper: "confetti", ribbon: "cranberry", melody: "lullaby", tune: null };

const EMPTY_LETTER: LetterDraft = { body: "", signoff: "", underline: "" };

export function emptyDraft(from = ""): Draft {
  return {
    v: 2,
    step: "who",
    to: "",
    from,
    about: "",
    letter: { ...EMPTY_LETTER },
    letterBefore: null,
    photosTitle: "",
    photos: [],
    voiceTitle: "",
    voice: null,
    promisesTitle: "",
    promises: ["", ""],
    tickets: [],
    wrapping: { ...DEFAULT_WRAPPING },
    wrappingChosen: false,
    ribbonChosen: false,
    spareTune: null,
    openAt: "",
    openLimit: null,
    drafting: null,
    draftsUsed: 0,
    usedAi: false,
    letterDrafted: false,
    sentId: null,
  };
}

const TEXT_MAX = {
  to: GIFT_LIMITS.name,
  from: GIFT_LIMITS.name,
  about: GIFT_LIMITS.about,
  photosTitle: GIFT_LIMITS.mediaTitle,
  voiceTitle: GIFT_LIMITS.mediaTitle,
  promisesTitle: GIFT_LIMITS.couponsTitle,
  openAt: 16,
} as const;
export type TextField = keyof typeof TEXT_MAX;

export const TICKET_MAX = {
  title: GIFT_LIMITS.ticketTitle,
  detail: GIFT_LIMITS.ticketDetail,
  code: GIFT_LIMITS.ticketCode,
  url: 500,
  when: GIFT_LIMITS.ticketWhen,
  question: GIFT_LIMITS.ticketQuestion,
  answer: GIFT_LIMITS.ticketAnswer,
} as const;
export type TicketField = keyof typeof TICKET_MAX;

export type Action =
  | { type: "text"; field: TextField; value: string }
  | { type: "letter"; field: "body" | "signoff"; value: string }
  | { type: "set-underline"; phrase: string | null }
  | { type: "add-photo"; id: string; key: string }
  | { type: "photo-caption"; id: string; value: string }
  /** `by` is -1 for earlier, 1 for later. */
  | { type: "move-photo"; id: string; by: number }
  | { type: "remove-photo"; id: string }
  | { type: "set-voice"; voice: VoiceDraft | null }
  | { type: "promise"; index: number; value: string }
  | { type: "add-promise" }
  | { type: "remove-promise"; index: number }
  | { type: "add-ticket"; id: string }
  | { type: "ticket"; id: string; field: TicketField; value: string }
  | { type: "ticket-lock"; id: string; lock: LockKind }
  | { type: "remove-ticket"; id: string }
  | { type: "set-paper"; paper: PaperId }
  | { type: "set-ribbon"; ribbon: RibbonId }
  | { type: "set-backdrop"; backdrop: BackdropId }
  /** null: anyone with the link. */
  | { type: "set-open-limit"; limit: number | null }
  /** "written" is the tune drafted for this box; anything else is a ready-made melody. */
  | { type: "set-melody"; melody: MelodyId | "written" }
  | { type: "start-draft"; target: DraftTarget }
  | { type: "draft-event"; event: GenerateEvent }
  | { type: "draft-failed"; error: StreamError }
  | { type: "stop-draft" }
  | { type: "dismiss-draft" }
  | { type: "undo-draft" }
  | { type: "go"; step: Step }
  | { type: "sent"; id: string }
  | { type: "reset" };

/* ---------- Questions the screens ask ---------- */

export function stepNumber(step: Step): number {
  return STEPS.indexOf(step) + 1;
}

export function stepAfter(step: Step): Step | null {
  return STEPS[STEPS.indexOf(step) + 1] ?? null;
}

export function stepBefore(step: Step): Step | null {
  return STEPS[STEPS.indexOf(step) - 1] ?? null;
}

export function draftsLeft(draft: Draft): number {
  return Math.max(0, DRAFTS_MAX - draft.draftsUsed);
}

export function isDrafting(draft: Draft, target?: DraftTarget): boolean {
  const d = draft.drafting;
  return Boolean(d && d.status === "running" && (!target || d.target === target));
}

export function canDraft(draft: Draft): boolean {
  return !isDrafting(draft) && draftsLeft(draft) > 0;
}

export function canAddPhoto(draft: Draft, pending = 0): boolean {
  return draft.photos.length + pending < GIFT_LIMITS.photosMax;
}

export function canAddTicket(draft: Draft): boolean {
  return draft.tickets.length < GIFT_LIMITS.ticketsMax;
}

/** Promises that have words in them, trimmed. */
export function writtenPromises(draft: Draft): string[] {
  return draft.promises.map((p) => p.trim()).filter(Boolean);
}

/** A ticket nobody has typed anything into: left out of the box, never an error. */
export function isBlankTicket(ticket: TicketDraft): boolean {
  return ![ticket.title, ticket.detail, ticket.code, ticket.url, ticket.when, ticket.question, ticket.answer].some((v) => v.trim());
}

export function filledTickets(draft: Draft): TicketDraft[] {
  return draft.tickets.filter((t) => !isBlankTicket(t));
}

/** A local "YYYY-MM-DDTHH:mm" as a moment in time, or null if it is not one. */
export function parseLocalTime(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A moment as the local "YYYY-MM-DDTHH:mm" a date-and-time field wants. */
export function toLocalTime(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/* ---------- Ribbon against paper ---------- */

/** True when the ribbon is the colour of the paper's ground, where it all but disappears. */
export function ribbonClashes(paper: PaperId, ribbon: RibbonId): boolean {
  const ground = PAPERS.find((p) => p.id === paper)?.base;
  return ground !== undefined && ground.toLowerCase() === RIBBONS[ribbon].toLowerCase();
}

/** A ribbon that shows well on each paper. */
const GOOD_RIBBON: Record<PaperId, RibbonId> = {
  confetti: "cranberry",
  stripes: "navy",
  stars: "marigold",
  dots: "navy",
  boughs: "cranberry",
};

/** The ribbon to use on this paper: the one given, unless it clashes. */
export function ribbonFor(paper: PaperId, ribbon: RibbonId): RibbonId {
  if (!ribbonClashes(paper, ribbon)) return ribbon;
  const good = GOOD_RIBBON[paper];
  return ribbonClashes(paper, good) ? (RIBBON_IDS.find((id) => !ribbonClashes(paper, id)) ?? ribbon) : good;
}

/* ---------- From draft to gift ---------- */

export interface BuiltGift {
  /** The box as it would be saved. Not yet checked: see validate.ts. */
  gift: Gift;
  /** Answers to ticket questions, by ticket id. */
  answers: Record<string, string>;
}

/** Puts the box together from the draft, leaving out everything left empty. */
export function buildGift(draft: Draft): BuiltGift {
  const objects: GiftObject[] = [];
  const answers: Record<string, string> = {};

  const body = draft.letter.body.trim();
  if (body) {
    const underline = draft.letter.underline.trim();
    objects.push({ type: "letter", id: "letter1", body, signoff: draft.letter.signoff.trim(), ...(underline ? { underline } : {}) });
  }
  if (draft.photos.length > 0) {
    objects.push({
      type: "photos",
      id: "photos1",
      title: draft.photosTitle.trim(),
      photos: draft.photos.map((p) => ({ key: p.key, caption: p.caption.trim() })),
    });
  }
  if (draft.voice) {
    objects.push({ type: "voice", id: "voice1", title: draft.voiceTitle.trim(), key: draft.voice.key, seconds: draft.voice.seconds });
  }
  const promises = writtenPromises(draft);
  if (promises.length > 0) {
    objects.push({ type: "coupons", id: "coupons1", title: draft.promisesTitle.trim() || PROMISES_TITLE, promises });
  }
  for (const ticket of filledTickets(draft)) {
    const question = ticket.question.trim();
    objects.push({
      type: "ticket",
      id: ticket.id,
      title: ticket.title.trim(),
      detail: ticket.detail.trim(),
      code: ticket.code.trim(),
      url: ticket.url.trim(),
      when: ticket.when.trim(),
      lock: ticket.lock === "question" ? { kind: "question", question } : { kind: "scratch" },
    });
    if (ticket.lock === "question" && ticket.answer.trim()) answers[ticket.id] = ticket.answer.trim();
  }

  const opens = parseLocalTime(draft.openAt);
  const gift: Gift = {
    v: 1,
    to: draft.to.trim(),
    from: draft.from.trim(),
    wrapping: draft.wrapping,
    objects,
    ...(opens ? { openAt: opens.toISOString() } : {}),
    ...(draft.openLimit !== null && isOpenLimit(draft.openLimit) ? { openLimit: draft.openLimit } : {}),
  };
  return { gift, answers };
}

/* ---------- The reducer ---------- */

function moved<T>(items: readonly T[], from: number, by: number): T[] {
  const to = from + by;
  if (from < 0 || to < 0 || to >= items.length || by === 0) return items as T[];
  const next = items.slice();
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

export function reducer(state: Draft, action: Action): Draft {
  switch (action.type) {
    case "text": {
      const value = action.value.slice(0, TEXT_MAX[action.field]);
      return value === state[action.field] ? state : { ...state, [action.field]: value };
    }

    case "letter": {
      if (isDrafting(state, "letter")) return state;
      const max = action.field === "body" ? GIFT_LIMITS.letterBody : GIFT_LIMITS.letterSignoff;
      const value = action.value.slice(0, max);
      if (value === state.letter[action.field]) return state;
      // Once the giver changes a drafted letter, the old one is no longer on offer.
      return { ...state, letter: { ...state.letter, [action.field]: value }, letterBefore: null };
    }

    case "set-underline": {
      const phrase = action.phrase?.replace(/\s+/g, " ").trim().slice(0, GIFT_LIMITS.letterUnderline).trim() ?? "";
      return phrase === state.letter.underline ? state : { ...state, letter: { ...state.letter, underline: phrase } };
    }

    case "add-photo":
      if (!canAddPhoto(state) || !/^[a-z0-9]{16,40}$/.test(action.key)) return state;
      if (state.photos.some((p) => p.id === action.id || p.key === action.key)) return state;
      return { ...state, photos: [...state.photos, { id: action.id, key: action.key, caption: "" }] };

    case "photo-caption":
      return {
        ...state,
        photos: state.photos.map((p) => (p.id === action.id ? { ...p, caption: action.value.slice(0, GIFT_LIMITS.photoCaption) } : p)),
      };

    case "move-photo": {
      const photos = moved(state.photos, state.photos.findIndex((p) => p.id === action.id), Math.sign(action.by));
      return photos === state.photos ? state : { ...state, photos };
    }

    case "remove-photo":
      return state.photos.some((p) => p.id === action.id) ? { ...state, photos: state.photos.filter((p) => p.id !== action.id) } : state;

    case "set-voice": {
      const voice = action.voice;
      if (!voice) return state.voice ? { ...state, voice: null } : state;
      if (!/^[a-z0-9]{16,40}$/.test(voice.key) || !(voice.seconds >= 1)) return state;
      return { ...state, voice: { key: voice.key, seconds: Math.min(voice.seconds, GIFT_LIMITS.voiceSeconds + 5) } };
    }

    case "promise": {
      if (action.index < 0 || action.index >= state.promises.length || isDrafting(state)) return state;
      const promises = state.promises.slice();
      promises[action.index] = action.value.replace(/\s*[\r\n]+\s*/g, " ").slice(0, GIFT_LIMITS.promise);
      return { ...state, promises };
    }

    case "add-promise":
      if (state.promises.length >= GIFT_LIMITS.promisesMax) return state;
      return { ...state, promises: [...state.promises, ""] };

    case "remove-promise":
      if (state.promises.length <= GIFT_LIMITS.promisesMin || action.index < 0 || action.index >= state.promises.length) return state;
      return { ...state, promises: state.promises.filter((_, i) => i !== action.index) };

    case "add-ticket": {
      if (!canAddTicket(state) || !/^[a-z0-9]{4,12}$/.test(action.id) || state.tickets.some((t) => t.id === action.id)) return state;
      const ticket: TicketDraft = { id: action.id, title: "", detail: "", code: "", url: "", when: "", lock: "scratch", question: "", answer: "" };
      return { ...state, tickets: [...state.tickets, ticket] };
    }

    case "ticket":
      return {
        ...state,
        tickets: state.tickets.map((t) => (t.id === action.id ? { ...t, [action.field]: action.value.slice(0, TICKET_MAX[action.field]) } : t)),
      };

    case "ticket-lock":
      return { ...state, tickets: state.tickets.map((t) => (t.id === action.id ? { ...t, lock: action.lock } : t)) };

    case "remove-ticket":
      return state.tickets.some((t) => t.id === action.id) ? { ...state, tickets: state.tickets.filter((t) => t.id !== action.id) } : state;

    case "set-paper":
      if (!PAPER_IDS.includes(action.paper)) return state;
      return {
        ...state,
        // A ribbon the giver did not pick moves out of the way of a paper it would vanish on.
        wrapping: { ...state.wrapping, paper: action.paper, ribbon: state.ribbonChosen ? state.wrapping.ribbon : ribbonFor(action.paper, state.wrapping.ribbon) },
        wrappingChosen: true,
      };

    case "set-ribbon":
      if (!RIBBON_IDS.includes(action.ribbon)) return state;
      return { ...state, wrapping: { ...state.wrapping, ribbon: action.ribbon }, wrappingChosen: true, ribbonChosen: true };

    case "set-backdrop":
      if (!BACKDROP_IDS.includes(action.backdrop)) return state;
      return { ...state, wrapping: { ...state.wrapping, backdrop: action.backdrop } };

    case "set-open-limit":
      if (action.limit !== null && !isOpenLimit(action.limit)) return state;
      return { ...state, openLimit: action.limit };

    case "set-melody": {
      const { wrapping } = state;
      if (action.melody === "written") {
        if (wrapping.tune || !state.spareTune) return state;
        return { ...state, wrapping: { ...wrapping, tune: state.spareTune }, spareTune: null, wrappingChosen: true };
      }
      if (!MELODY_IDS.includes(action.melody)) return state;
      if (!wrapping.tune && wrapping.melody === action.melody) return state;
      return {
        ...state,
        wrapping: { ...wrapping, tune: null, melody: action.melody },
        spareTune: wrapping.tune ?? state.spareTune,
        wrappingChosen: true,
      };
    }

    case "start-draft":
      if (!canDraft(state)) return state;
      return { ...state, drafting: { target: action.target, status: "running", letter: "", error: null } };

    case "draft-event":
      return applyDraftEvent(state, action.event);

    case "draft-failed":
      if (!isDrafting(state)) return state;
      return { ...state, drafting: { ...state.drafting!, status: "error", error: action.error } };

    case "stop-draft":
    case "dismiss-draft":
      return state.drafting ? { ...state, drafting: null } : state;

    case "undo-draft":
      if (!state.letterBefore || isDrafting(state)) return state;
      return { ...state, letter: state.letterBefore, letterBefore: null };

    case "go":
      if (action.step === state.step || !STEPS.includes(action.step)) return state;
      return { ...state, step: action.step };

    case "sent":
      return { ...state, sentId: action.id };

    case "reset":
      return emptyDraft(state.from);
  }
}

function applyDraftEvent(state: Draft, event: GenerateEvent): Draft {
  const drafting = state.drafting;
  if (!drafting || drafting.status !== "running") return state;

  switch (event.type) {
    case "letter-delta":
      if (drafting.target !== "letter") return state;
      return { ...state, drafting: { ...drafting, letter: drafting.letter + event.text } };

    case "error":
      return { ...state, drafting: { ...drafting, status: "error", error: { code: event.code, message: event.message } } };

    case "done": {
      let next: Draft = { ...state, drafting: null, draftsUsed: state.draftsUsed + 1, usedAi: true };
      const letter = event.gift.objects.find((o) => o.type === "letter");
      const coupons = event.gift.objects.find((o) => o.type === "coupons");

      if (drafting.target === "letter" && letter?.type === "letter") {
        const had = state.letter.body.trim() || state.letter.signoff.trim() ? state.letter : null;
        next = {
          ...next,
          letter: {
            body: letter.body.slice(0, GIFT_LIMITS.letterBody),
            signoff: letter.signoff.slice(0, GIFT_LIMITS.letterSignoff),
            underline: (letter.underline ?? "").slice(0, GIFT_LIMITS.letterUnderline),
          },
          letterBefore: had,
          letterDrafted: true,
        };
      }
      // Promises are filled in when they were asked for, or when the giver has written none.
      const fillPromises = drafting.target === "promises" || writtenPromises(state).length === 0;
      if (fillPromises && coupons?.type === "coupons") {
        next = {
          ...next,
          promisesTitle: coupons.title.slice(0, GIFT_LIMITS.couponsTitle),
          promises: coupons.promises.slice(0, GIFT_LIMITS.promisesMax).map((p) => p.slice(0, GIFT_LIMITS.promise)),
        };
      }
      // The wrapping is only a suggestion: it never overrides a choice already made.
      if (!state.wrappingChosen) {
        const { paper, ribbon, melody, tune } = event.gift.wrapping;
        next = { ...next, wrapping: { ...state.wrapping, paper, ribbon: ribbonFor(paper, ribbon), melody, tune }, spareTune: null };
      }
      return next;
    }

    default:
      return state;
  }
}

/* ---------- A gift back ---------- */

/** True when the giver has put anything in the box: words, photos, a recording, promises or a ticket. */
export function hasContents(draft: Draft): boolean {
  return Boolean(
    draft.letter.body.trim() ||
      draft.letter.signoff.trim() ||
      draft.photos.length > 0 ||
      draft.voice ||
      writtenPromises(draft).length > 0 ||
      filledTickets(draft).length > 0,
  );
}

/**
 * The draft to open the make flow with when someone wraps a gift back: a
 * new box at step one with both names on the tag. A box this tab already
 * holds, unsent and with something in it, is left exactly as it is: that
 * work is for whoever it was started for, and is never re-addressed.
 */
export function replyDraft(existing: Draft | null, names: { to: string; from: string }): Draft {
  if (existing && !existing.sentId && hasContents(existing)) return existing;
  const tidy = (name: string) => name.trim().slice(0, GIFT_LIMITS.name).trim();
  return { ...emptyDraft(tidy(names.from)), to: tidy(names.to) };
}

/* ---------- After a reload ---------- */

/** A stream cannot survive a reload, so a draft that was mid-stream comes back without it. */
export function settleAfterLoad(draft: Draft): Draft {
  return draft.drafting ? { ...draft, drafting: null } : draft;
}

/** A short random id for something the giver adds. */
export function newObjectId(random: () => number = Math.random): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "t";
  for (let i = 0; i < 7; i++) id += alphabet[Math.floor(random() * alphabet.length)] ?? "x";
  return id;
}
