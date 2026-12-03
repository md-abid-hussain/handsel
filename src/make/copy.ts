/** Words used across the make flow, kept together so they stay consistent. */
import type { GenerateStep, GiftObjectType, RerollTarget } from "../../shared/gift";
import type { StreamErrorCode } from "./draft";

export const STEP_LABEL: Record<GenerateStep, string> = {
  wrapping: "Choosing the paper",
  letter: "Writing the letter",
  coupons: "Making a few promises",
  tune: "Composing a tune",
};

/** The object each step puts in the box. */
export const STEP_OBJECT: Record<GenerateStep, GiftObjectType | null> = {
  wrapping: null,
  letter: "letter",
  coupons: "coupons",
  tune: "musicbox",
};

export const OBJECT_NAME: Record<GiftObjectType, string> = {
  letter: "the letter",
  coupons: "the promises",
  musicbox: "the music box",
  ticket: "the ticket",
  photos: "the photographs",
  voice: "the voice note",
};

export const REROLL_LABEL: Record<RerollTarget, { idle: string; busy: string }> = {
  letter: { idle: "Write it again", busy: "Writing it again" },
  coupons: { idle: "New promises", busy: "Making new promises" },
  tune: { idle: "New tune", busy: "Composing" },
  wrapping: { idle: "Choose new wrapping for me", busy: "Choosing" },
};

/** What went wrong while making the box, and what the giver can do about it. */
export const MAKE_ERROR: Record<StreamErrorCode, { title: string; body: string; fix: "retry" | "describe" }> = {
  rate_limited: {
    title: "A lot of boxes are being made right now",
    body: "Wait a few minutes, then try again. What you wrote is saved.",
    fix: "retry",
  },
  declined: {
    title: "That description can't be used",
    body: "Change a few of the words about them, then make the box again.",
    fix: "describe",
  },
  bad_request: {
    title: "The description couldn't be read",
    body: "Check the names and what you wrote about them, then try again.",
    fix: "describe",
  },
  unavailable: {
    title: "Box-making isn't working right now",
    body: "Try again in a moment. What you wrote is saved.",
    fix: "retry",
  },
  dropped: {
    title: "The connection dropped before the box was finished",
    body: "Try again. What you wrote is saved.",
    fix: "retry",
  },
};

/** The same problems, said briefly next to the part that was being remade. */
export const REROLL_ERROR: Record<StreamErrorCode, string> = {
  rate_limited: "Too many requests right now. Try again in a few minutes.",
  declined: "That part couldn't be rewritten. You can still edit it by hand.",
  bad_request: "Something in the box couldn't be read. Fill in any empty fields, then try again.",
  unavailable: "That didn't finish. Try again in a moment.",
  dropped: "The connection dropped. Try again.",
};

/** Cycled as the placeholder of the describe box. Concrete, so people see what helps. */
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

/** "a letter, three promises and a music box" */
export function describeContents(objects: ReadonlyArray<{ type: GiftObjectType; promises?: readonly string[] }>): string {
  const parts = objects.map((o) => {
    if (o.type === "letter") return "a letter";
    if (o.type === "coupons") return `${countWord(o.promises?.length ?? 0)} promises`;
    if (o.type === "musicbox") return "a music box";
    return "a ticket";
  });
  const tickets = parts.filter((p) => p === "a ticket").length;
  const merged = parts.filter((p) => p !== "a ticket");
  if (tickets === 1) merged.push("a ticket");
  if (tickets > 1) merged.push(`${countWord(tickets)} tickets`);
  if (merged.length === 0) return "nothing yet";
  if (merged.length === 1) return merged[0] ?? "";
  return `${merged.slice(0, -1).join(", ")} and ${merged[merged.length - 1]}`;
}
