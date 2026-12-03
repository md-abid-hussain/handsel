/**
 * Checks each step of the draft and says what to fix in plain words, keyed
 * by the field that needs fixing:
 *   "to", "from", "about", "promises", "promisesTitle", "openAt", "box",
 *   "<ticketId>.<field>".
 */
import { GIFT_LIMITS, Gift, SaveGiftRequest } from "../../shared/gift";
import { STEPS, buildGift, filledTickets, parseLocalTime, writtenPromises, type BuiltGift, type Draft, type Step } from "./draft";

export type FieldErrors = Record<string, string>;

const L = GIFT_LIMITS;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function nameError(value: string, who: "for" | "from"): string | undefined {
  const name = value.trim();
  if (!name) return who === "for" ? "Write who it's for" : "Write who it's from";
  if (name.length > L.name) return `Keep the name to ${L.name} characters`;
  return undefined;
}

/** What stops a draft being asked for, if anything. */
export function aboutError(about: string): string | undefined {
  const text = about.trim();
  if (text.length < L.aboutMin) return "Write a few words about them first";
  if (text.length > L.about) return `Keep it to ${L.about} characters`;
  return undefined;
}

/** What is wrong on one step, if anything. `now` is the time to measure "open on" against. */
export function stepErrors(draft: Draft, step: Step, now: Date = new Date()): FieldErrors {
  const errors: FieldErrors = {};
  const put = (key: string, message: string | undefined) => {
    if (message) errors[key] ??= message;
  };

  switch (step) {
    case "who":
      put("to", nameError(draft.to, "for"));
      put("from", nameError(draft.from, "from"));
      break;

    case "promises": {
      const written = writtenPromises(draft).length;
      if (written === 1) put("promises", `Write at least ${L.promisesMin} promises, or clear this one to leave them out`);
      if (written >= L.promisesMin && !draft.promisesTitle.trim()) put("promisesTitle", "Give the promises a heading");
      break;
    }

    case "present":
      for (const ticket of filledTickets(draft)) {
        if (!ticket.title.trim()) put(`${ticket.id}.title`, "Say what it is");
        const url = ticket.url.trim();
        if (url && !/^https:\/\/[^\s]+$/.test(url)) put(`${ticket.id}.url`, "Links need to start with https://");
        if (ticket.lock === "question") {
          if (!ticket.question.trim()) put(`${ticket.id}.question`, "Write the question they'll be asked");
          // The server ignores case, spacing and punctuation, so an answer needs a letter or a number in it.
          if (!/[\p{L}\p{N}]/u.test(ticket.answer)) put(`${ticket.id}.answer`, "Write the answer that opens it");
        }
      }
      break;

    case "wrapping":
      if (draft.openAt) {
        const opens = parseLocalTime(draft.openAt);
        if (!opens) put("openAt", "Choose a date and a time");
        else if (opens.getTime() <= now.getTime()) put("openAt", "Choose a time that hasn't passed yet");
        else if (opens.getTime() > now.getTime() + YEAR_MS) put("openAt", "Choose a time within the next year");
      }
      break;

    case "send":
      if (buildGift(draft).gift.objects.length === 0) put("box", "The box is empty. Put at least one thing in it.");
      break;

    case "letter":
    case "photos":
    case "voice":
      break;
  }
  return errors;
}

/** The first step with something to fix, in order, or null when the box is ready. */
export function firstProblemStep(draft: Draft, now: Date = new Date()): Step | null {
  return STEPS.find((step) => Object.keys(stepErrors(draft, step, now)).length > 0) ?? null;
}

/** The box ready to send, checked against the shared contract; null if it would be refused. */
export function readyGift(draft: Draft): BuiltGift | null {
  const built = buildGift(draft);
  const gift = Gift.safeParse(built.gift);
  if (!gift.success) return null;
  const request = SaveGiftRequest.safeParse({ gift: gift.data, answers: built.answers });
  if (!request.success) return null;
  return { gift: request.data.gift, answers: request.data.answers ?? {} };
}

export type Picked = { ok: true; phrase: string } | { ok: false; why: "none" | "long" | "lines" };

/** What the giver has selected in the letter, as something that could be underlined. */
export function pickedPhrase(body: string, start: number, end: number): Picked {
  const phrase = body.slice(Math.min(start, end), Math.max(start, end)).trim();
  if (phrase.length < 2) return { ok: false, why: "none" };
  if (/[\r\n]/.test(phrase)) return { ok: false, why: "lines" };
  if (phrase.length > GIFT_LIMITS.letterUnderline) return { ok: false, why: "long" };
  return { ok: true, phrase };
}
