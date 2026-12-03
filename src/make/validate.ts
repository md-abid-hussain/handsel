/**
 * Checks what the giver typed against the shared schemas and says what to
 * fix in plain words, keyed by the field that needs fixing:
 *   "to", "from", "about", "objects", "wrapping",
 *   "<objectId>.<field>", "<objectId>.promises", "<objectId>.promises.<i>".
 */
import type { z } from "zod";
import { GIFT_LIMITS, GenerateRequest, Gift, type GiftObject } from "../../shared/gift";
import type { Inputs } from "./draft";

export type FieldErrors = Record<string, string>;

interface Messages {
  empty?: string;
  long?: string;
  format?: string;
}

const L = GIFT_LIMITS;

const MESSAGES: Record<string, Messages> = {
  to: { empty: "Write who it's for", long: `Keep the name to ${L.name} characters` },
  from: { empty: "Write who it's from", long: `Keep the name to ${L.name} characters` },
  about: { empty: "Write a few words about them", long: `Keep it to ${L.about} characters` },
  objects: { empty: "Put at least one thing in the box", long: `A box holds up to ${L.objectsMax} things` },
  "letter.body": { empty: "The letter needs a few words", long: `Keep the letter to ${L.letterBody} characters` },
  "letter.signoff": { long: `Keep the sign-off to ${L.letterSignoff} characters` },
  "letter.underline": { long: `Underline ${L.letterUnderline} characters at most` },
  "coupons.title": { empty: "Give the promises a heading", long: `Keep the heading to ${L.couponsTitle} characters` },
  "coupons.promises": { empty: `Keep at least ${L.promisesMin} promises`, long: `Keep it to ${L.promisesMax} promises` },
  "coupons.promise": { empty: "Write a promise here, or remove this one", long: `Keep each promise to ${L.promise} characters` },
  "musicbox.title": { empty: "Give the music box a name", long: `Keep the name to ${L.musicBoxTitle} characters` },
  "ticket.title": { empty: "Give the ticket a title", long: `Keep the title to ${L.ticketTitle} characters` },
  "ticket.detail": { long: `Keep the details to ${L.ticketDetail} characters` },
  "ticket.code": { long: `Keep the code to ${L.ticketCode} characters` },
  "ticket.url": { format: "Links need to start with https://", long: "That link is too long" },
  "ticket.when": { long: `Keep this to ${L.ticketWhen} characters` },
};

function message(key: string, issue: z.core.$ZodIssue): string {
  const set = MESSAGES[key] ?? {};
  const kind = issue.code === "too_small" ? "empty" : issue.code === "too_big" ? "long" : "format";
  return set[kind] ?? set.format ?? set.empty ?? "Check this";
}

/** What is wrong with the describe step, if anything. */
export function inputErrors(inputs: Inputs): FieldErrors {
  const result = GenerateRequest.safeParse(inputs);
  const errors: FieldErrors = {};
  if (result.success) return errors;
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "about");
    errors[key] ??= message(key, issue);
  }
  return errors;
}

/** The fields of an object in the box, as the screens name them. */
export function fieldKey(object: GiftObject, field: string): string {
  return `${object.id}.${field}`;
}

/** What is wrong with the box, if anything. */
export function giftErrors(gift: Gift): FieldErrors {
  const result = Gift.safeParse(gift);
  const errors: FieldErrors = {};
  if (result.success) return errors;
  for (const issue of result.error.issues) {
    const [first, index, field, sub] = issue.path;
    if (first === "to" || first === "from") {
      errors[first] ??= message(first, issue);
    } else if (first === "objects" && typeof index === "number") {
      const object = gift.objects[index];
      if (!object) continue;
      if (field === "promises" && typeof sub === "number") {
        errors[`${object.id}.promises.${sub}`] ??= message("coupons.promise", issue);
      } else if (typeof field === "string") {
        errors[fieldKey(object, field)] ??= message(`${object.type}.${field}`, issue);
      }
    } else if (first === "objects") {
      errors.objects ??= message("objects", issue);
    } else if (first === "wrapping") {
      errors.wrapping ??= "Choose a paper and a ribbon";
    } else if (first === undefined) {
      // A rule about the whole box, such as two letters in one box.
      errors.objects ??= "There are too many of one kind of thing in the box";
    }
  }
  return errors;
}

/** The box with every text trimmed, ready to send; null if it is not valid. */
export function cleanGift(gift: Gift): Gift | null {
  const result = Gift.safeParse(gift);
  return result.success ? result.data : null;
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
