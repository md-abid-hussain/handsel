/** Words used across the make flow, kept together so they stay consistent. */
import type { Gift } from "../../shared/gift";
import type { Step, StreamErrorCode } from "./draft";

/** Each step's short name, for the list on the last page and for messages. */
export const STEP_NAME: Record<Step, string> = {
  who: "Names",
  letter: "Letter",
  photos: "Photos",
  voice: "Voice note",
  promises: "Promises",
  present: "The present",
  wrapping: "Wrapping",
  send: "Send",
};

/** What went wrong with a draft, and what the giver can do about it. */
export const DRAFT_ERROR: Record<StreamErrorCode, string> = {
  rate_limited: "Too many drafts are being written right now. Wait a few minutes, then try again.",
  declined: "Those words about them can't be used for a draft. Change a few, or write it yourself.",
  bad_request: "The names or the words about them couldn't be read. Check them, then try again.",
  unavailable: "Drafting isn't working right now. Try again in a moment, or write it yourself.",
  dropped: "The connection dropped before the draft was finished. Try again.",
};

/** Shown faintly in the empty notepad. Concrete, so people see what helps. */
export const ABOUT_EXAMPLES = [
  "My sister. Just moved to Glasgow for her first job, misses Mum's cardamom tea, sings every word in the car.",
  "Dad. Retired in June, grows far too many tomatoes, still tells the story of the night the power went out.",
  "Sam, my best friend since we were nine. Learning to skate at 31, keeps every concert ticket.",
  "Grandma Ines. Taught me every card game she knows, cheats at all of them, calls at six every Sunday.",
  "My partner. Up before the birds to bake bread, reads three books at once, hates surprises but loves being remembered.",
];

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six"];

export function countWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

function joined(parts: string[]): string {
  if (parts.length === 0) return "nothing yet";
  if (parts.length === 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** "Only the first person who opens the link can see inside." */
export function openLimitLine(limit: number): string {
  return limit === 1
    ? "Only the first person who opens the link can see inside."
    : `Only the first ${limit} people who open the link can see inside.`;
}

/** The same words with a capital at the start, to open a sentence. */
export function capitalised(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "a letter, three photos, a voice note, two promises and a ticket" */
export function describeContents(objects: Gift["objects"]): string {
  const parts: string[] = [];
  let tickets = 0;
  for (const o of objects) {
    if (o.type === "letter") parts.push("a letter");
    else if (o.type === "photos") parts.push(o.photos.length === 1 ? "a photo" : `${countWord(o.photos.length)} photos`);
    else if (o.type === "voice") parts.push("a voice note");
    else if (o.type === "coupons") parts.push(`${countWord(o.promises.length)} promises`);
    else if (o.type === "musicbox") parts.push("a music box");
    else tickets += 1;
  }
  if (tickets === 1) parts.push("a ticket");
  if (tickets > 1) parts.push(`${countWord(tickets)} tickets`);
  return joined(parts);
}
