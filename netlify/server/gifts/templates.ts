/**
 * Hand-written parts for when the model is not used: no key configured, the
 * model failed or timed out, or a limit was reached. Choices come from a hash
 * of the request, so the same request always gives the same gift.
 *
 * Every template fits the gift limits with the longest names allowed (24
 * characters each); tests check this.
 */
import {
  GIFT_LIMITS,
  MELODY_IDS,
  PAPER_IDS,
  RIBBON_IDS,
  type GenerateRequest,
  type MelodyId,
  type PaperId,
  type RibbonId,
} from "../../../shared/gift.ts";
import { hashString, rng } from "../../../shared/rng.ts";

export const LETTER_TEMPLATES: readonly string[] = [
  "Dear {to},\n\nI wanted to give you something you could actually open, so I made you this little box. Inside are a few promises I mean to keep and a tune to go with them. Thank you for being so easy to love and so hard to shop for.",
  "Hi {to},\n\nSome people make ordinary days better just by being in them. You are one of those people. This box is a small way of saying that out loud. Tear the paper slowly, keep the promises somewhere safe, and call them in whenever you like.",
  "Dear {to},\n\nI don't say it often enough, so I'm wrapping it up instead: I'm really glad you're in my life. You make things feel lighter, and you have a way of noticing what matters. This little box is for you, with all my thanks.",
  "{to},\n\nThis is a small gift, but it comes with a big thank-you. For your patience, your laughter and all the times you showed up without being asked. I hope the tune makes you smile and the promises come in handy soon.",
  "Dear {to},\n\nI tried to think of something that would suit you, and kept coming back to time. Time together, time to help, time to just sit and talk. So that is what is in here, folded into a few promises. Use them well.",
  "Hello {to},\n\nA gift should be a little bit of a surprise, so I hope this one is. There's a tune, a few promises and a lot of affection packed in with them. Thank you for everything you are and everything you do.",
  "Dear {to},\n\nYou deserve more than a card, so here is a box to open instead. It holds a few things I'd love to do for you and a little melody to play while you tear. Mostly, it holds my thanks for having you around.",
  "{to},\n\nThis comes with my warmest wishes. I hope it brightens your day the way you brighten mine. Keep the promises close, play the tune when you need a lift, and know that someone is thinking of you.",
  "Dear {to},\n\nI'm not always good with words, so I let the wrapping paper do some of the talking. Underneath it are a few promises that are entirely yours to claim. Thank you for being someone I'm so glad to know.",
  "Dearest {to},\n\nHere's a little box made just for you. It can't hold everything I'd like to say, but it holds the important part: you matter to me, and I'm grateful for you every day. Happy opening.",
];

/**
 * Closing words only, never a name: the letter prints the giver's name under
 * the sign-off (the same rule the model is given).
 */
export const SIGNOFF_TEMPLATES: readonly string[] = ["With love,", "Warmly,", "Love always,", "With thanks,", "Yours,", "Big hugs,"];

/** Things one person can do for another at no real cost. */
export const PROMISE_TEMPLATES: readonly string[] = [
  "One long walk together, wherever you choose",
  "Breakfast made by me, on a slow morning",
  "A film night at home, and you pick the film",
  "One hour of help with anything on your list",
  "A phone call with no rush to hang up",
  "A week of me doing the dishes",
  "A homemade dinner, cooked start to finish by me",
  "An afternoon of tidying, side by side",
  "A handwritten letter, sent when you least expect it",
  "One morning to sleep in while I handle things",
  "A cup of tea, brought to you, no questions asked",
  "A whole afternoon together, phones away",
  "One errand done for you, no complaints",
  "A playlist made just for you",
  "A picnic with whatever is in the kitchen",
  "One evening of board games, your rules",
  "A long talk about anything you like",
  "Help with one chore you've been putting off",
  "A photo walk around the neighbourhood",
  "An afternoon where you choose what we do",
];

export const COUPON_TITLE_TEMPLATES: readonly string[] = [
  "Promises for {to}",
  "{to}'s coupon book",
  "Yours to redeem",
  "Little promises",
];

export interface Names {
  to: string;
  from: string;
}

export function fill(template: string, names: Names): string {
  return template.replaceAll("{to}", names.to).replaceAll("{from}", names.from);
}

/** A stable seed for a request: same names and description, same seed. */
export function requestSeed(request: GenerateRequest, salt = ""): number {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return hashString(`${norm(request.to)}\n${norm(request.from)}\n${norm(request.about)}\n${salt}`);
}

/** Picks an item by seed, skipping any listed in `avoid` when possible. */
export function pick<T>(items: readonly T[], seed: number, avoid: readonly T[] = []): T {
  const n = items.length;
  const start = seed % n;
  for (let i = 0; i < n; i++) {
    const item = items[(start + i) % n] as T;
    if (!avoid.includes(item)) return item;
  }
  return items[start] as T;
}

/** `count` distinct items in a seeded order. */
export function pickMany<T>(items: readonly T[], seed: number, count: number, avoid: readonly T[] = []): T[] {
  const next = rng(seed);
  const pool = items.filter((item) => !avoid.includes(item));
  const source = pool.length >= count ? [...pool] : [...items];
  for (let i = source.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [source[i], source[j]] = [source[j] as T, source[i] as T];
  }
  return source.slice(0, count);
}

export interface WrappingChoice {
  paper: PaperId;
  ribbon: RibbonId;
  melody: MelodyId;
}

export function templateWrapping(request: GenerateRequest, avoid?: WrappingChoice): WrappingChoice {
  const seed = requestSeed(request, "wrapping");
  const choice: WrappingChoice = {
    paper: pick(PAPER_IDS, seed, avoid ? [avoid.paper] : []),
    ribbon: pick(RIBBON_IDS, seed >>> 8, avoid ? [avoid.ribbon] : []),
    melody: pick(MELODY_IDS, seed >>> 16, avoid ? [avoid.melody] : []),
  };
  return choice;
}

export interface LetterText {
  body: string;
  signoff: string;
}

export function templateLetter(request: GenerateRequest, avoidBody?: string): LetterText {
  const seed = requestSeed(request, "letter");
  const bodies = LETTER_TEMPLATES.map((t) => fill(t, request));
  const body = pick(bodies, seed, avoidBody === undefined ? [] : [avoidBody]);
  const signoff = fill(pick(SIGNOFF_TEMPLATES, seed >>> 8), request);
  return { body, signoff };
}

export interface CouponsText {
  title: string;
  promises: string[];
}

export function templateCoupons(request: GenerateRequest, avoid: readonly string[] = []): CouponsText {
  const seed = requestSeed(request, "coupons");
  return {
    title: fill(pick(COUPON_TITLE_TEMPLATES, seed), request),
    promises: pickMany(PROMISE_TEMPLATES, seed >>> 4, 3, avoid),
  };
}

/** Splits text into small pieces that concatenate back to it exactly, for a typed-out look. */
export function chunkText(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

/** Checks a template set against the limits, with names at their longest. */
export function templatesFitLimits(): boolean {
  const longest: Names = { to: "x".repeat(GIFT_LIMITS.name), from: "y".repeat(GIFT_LIMITS.name) };
  return (
    LETTER_TEMPLATES.length >= 8 &&
    PROMISE_TEMPLATES.length >= 16 &&
    LETTER_TEMPLATES.every((t) => fill(t, longest).length <= GIFT_LIMITS.letterBody) &&
    SIGNOFF_TEMPLATES.every((t) => fill(t, longest).length <= GIFT_LIMITS.letterSignoff) &&
    PROMISE_TEMPLATES.every((t) => t.length <= GIFT_LIMITS.promise) &&
    COUPON_TITLE_TEMPLATES.every((t) => fill(t, longest).length <= GIFT_LIMITS.couponsTitle)
  );
}
