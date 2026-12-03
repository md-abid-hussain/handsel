/**
 * Checks everything the model returns before it reaches a gift: schema,
 * length limits and a few content rules. Trims and clamps where that is
 * safe; anything else counts as a failed attempt.
 */
import { z } from "zod";
import {
  BEATS,
  GIFT_LIMITS,
  MELODY_IDS,
  PAPER_IDS,
  RIBBON_IDS,
  SCALES,
  Tune,
} from "../../../shared/gift.ts";
import type { Brief } from "./prompts.ts";
import type { WrappingChoice } from "./templates.ts";

/** Normalises line endings, drops control characters and zero-width marks, trims. */
export function cleanText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f​⁠﻿]/g, "")
    .trim();
}

/** One line of text: inner whitespace collapsed, wrapping quotes and list markers removed. */
export function cleanLine(s: string): string {
  return cleanText(s)
    .replace(/\s+/g, " ")
    .replace(/^(?:[-*•]\s+|\d{1,2}[.)]\s+)/, "")
    .replace(/^["'“‘](.*)["'”’]$/, "$1")
    .trim();
}

/**
 * Shortens a line to `max` characters at a word boundary, or returns null if
 * that would lose more than half of it.
 */
export function clampWords(s: string, max: number): string | null {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  if (space < max / 2) return null;
  return cut
    .slice(0, space)
    .replace(/[\s,;:\-–—]+$/, "")
    .trim();
}

/**
 * Most words a letter may have. The prompt asks for at most 70; this leaves
 * room for a little overshoot but stops a ramble that still fits in 600
 * characters. Scripts written without spaces are held by the character limit.
 */
export const LETTER_WORD_LIMIT = 100;

/** Words in a text, for length reports; scripts without spaces count as one word per run. */
export function countWords(s: string): number {
  return s.split(/\s+/).filter(Boolean).length;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentions(text: string, name: string): boolean {
  const n = name.trim();
  if (!n) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(n)}($|[^\\p{L}\\p{N}])`, "iu").test(text);
}

/**
 * The words that close a letter, kept free of the wrong names. The letter
 * prints the sender's name under the sign-off unless the sign-off already
 * holds it, so a sign-off is either a bare closing phrase ("With love,") or
 * one that ends with the sender's own name. Anything naming the recipient is
 * replaced; a trailing capitalised name that is not the sender's is dropped.
 */
export function fixSignoff(signoff: string, names: { to: string; from: string }, fallback: string): string {
  const s = cleanLine(signoff);
  if (!s || s.length > GIFT_LIMITS.letterSignoff || s.includes("<")) return fallback;
  if (mentions(s, names.from)) return s;
  if (mentions(s, names.to)) return fallback;
  // "With love, Sam" when the sender is not Sam: keep "With love,".
  const named = /^(.*[,،、，])\s*(\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*)?)\.?$/u.exec(s);
  if (named?.[1]) return named[1].trim();
  return s;
}

/**
 * Promises that touch money, purchases, medicine or law break the coupon
 * rule. The model is told so; this is a second, deliberately blunt check
 * (English only) that drops a matching promise.
 */
const OFF_LIMITS_PROMISE =
  /[$€£¥₹₩₽]|\b(?:money|cash|pay|paid|buy|bought|purchas\w*|shopping|dollars?|euros?|gift ?cards?|vouchers?|loans?|doctors?|medic\w*|prescriptions?|lawyers?|legal|therapy|tickets?|subscriptions?)\b/i;

export function promiseAllowed(promise: string): boolean {
  return !OFF_LIMITS_PROMISE.test(promise);
}

/* ---------- Wrapping ---------- */

export const WrappingReply = z.object({
  suitable: z.boolean(),
  paper: z.enum(PAPER_IDS),
  ribbon: z.enum(RIBBON_IDS),
  melody: z.enum(MELODY_IDS),
});

export type Checked<T> = { kind: "ok"; value: T } | { kind: "declined" } | { kind: "invalid"; reason: string };

export function checkWrapping(raw: unknown): Checked<WrappingChoice> {
  const parsed = WrappingReply.safeParse(raw);
  if (!parsed.success) return { kind: "invalid", reason: "wrapping schema" };
  if (!parsed.data.suitable) return { kind: "declined" };
  const { paper, ribbon, melody } = parsed.data;
  return { kind: "ok", value: { paper, ribbon, melody } };
}

/* ---------- Brief ---------- */

const BriefReply = z.object({
  language: z.string(),
  relationship: z.string(),
  tone: z.string(),
  facts: z.array(z.string()),
});

export const BRIEF_LIMITS = { language: 40, relationship: 60, tone: 60, fact: 160, facts: 10 } as const;

/**
 * The brief from a reply, cleaned and bounded, or null when there is none to
 * use. A missing brief is not a failure: the letter and coupons are then
 * written from the description alone.
 */
export function readBrief(raw: unknown): Brief | null {
  const parsed = BriefReply.safeParse(raw);
  if (!parsed.success) return null;
  const short = (s: string, max: number) => clampWords(cleanLine(s), max) ?? "";
  const language = short(parsed.data.language, BRIEF_LIMITS.language);
  if (!language) return null;
  const facts = parsed.data.facts
    .map(cleanLine)
    .filter((f) => f.length > 0 && f.length <= BRIEF_LIMITS.fact)
    .slice(0, BRIEF_LIMITS.facts);
  return {
    language,
    relationship: short(parsed.data.relationship, BRIEF_LIMITS.relationship),
    tone: short(parsed.data.tone, BRIEF_LIMITS.tone) || "warm",
    facts,
  };
}

/** A brief on its own (the re-roll call): declines like the other steps, and needs a usable brief. */
export function checkBrief(raw: unknown): Checked<Brief> {
  if (typeof raw === "object" && raw !== null && (raw as { suitable?: unknown }).suitable === false) return { kind: "declined" };
  const brief = readBrief(raw);
  return brief ? { kind: "ok", value: brief } : { kind: "invalid", reason: "brief schema" };
}

/* ---------- Coupons ---------- */

export const CouponsReply = z.object({
  suitable: z.boolean(),
  title: z.string(),
  promises: z.array(z.string()),
});

export function checkCoupons(raw: unknown): Checked<{ title: string; promises: string[] }> {
  const parsed = CouponsReply.safeParse(raw);
  if (!parsed.success) return { kind: "invalid", reason: "coupons schema" };
  if (!parsed.data.suitable) return { kind: "declined" };
  const title = clampWords(cleanLine(parsed.data.title), GIFT_LIMITS.couponsTitle);
  if (!title) return { kind: "invalid", reason: "coupons title" };
  const seen = new Set<string>();
  const promises: string[] = [];
  for (const p of parsed.data.promises) {
    const line = cleanLine(p);
    const key = line.toLowerCase();
    if (!line || line.length > GIFT_LIMITS.promise || !promiseAllowed(line) || seen.has(key)) continue;
    seen.add(key);
    promises.push(line);
    if (promises.length === GIFT_LIMITS.promisesMax) break;
  }
  if (promises.length < GIFT_LIMITS.promisesMin) return { kind: "invalid", reason: "too few promises" };
  return { kind: "ok", value: { title, promises } };
}

/* ---------- Tune ---------- */

export const TuneReply = z.object({
  scale: z.enum(["major", "pentatonic"]),
  root: z.number(),
  bpm: z.number(),
  notes: z.array(z.object({ degree: z.number().nullable(), beats: z.number() })),
});

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * The musical checks beyond the schema: enough pitched notes, not too many
 * rests, a singable range, no wild leaps, and a last note on the tonic.
 */
export function tuneProblem(tune: Tune): string | null {
  const size = SCALES[tune.scale].length;
  const pitched = tune.notes.map(([d]) => d).filter((d): d is number => d !== null);
  if (pitched.length < 8) return "too few notes";
  if (tune.notes.length - pitched.length > tune.notes.length / 3) return "too many rests";
  if (Math.max(...pitched) - Math.min(...pitched) > 12) return "range too wide";
  for (let i = 1; i < pitched.length; i++) {
    if (Math.abs((pitched[i] as number) - (pitched[i - 1] as number)) > 7) return "leap too wide";
  }
  const totalBeats = tune.notes.reduce((sum, [, beats]) => sum + beats, 0);
  if (totalBeats < 8 || totalBeats > 64) return "length";
  const last = pitched.at(-1) as number;
  if (((last % size) + size) % size !== 0) return "does not end on the tonic";
  return null;
}

export function checkTune(raw: unknown): Checked<Tune> {
  const parsed = TuneReply.safeParse(raw);
  if (!parsed.success) return { kind: "invalid", reason: "tune schema" };
  const reply = parsed.data;
  const notes: Array<[number | null, number]> = [];
  for (const n of reply.notes) {
    if (n.degree !== null && !Number.isInteger(n.degree)) return { kind: "invalid", reason: "degree" };
    if (!(BEATS as readonly number[]).includes(n.beats)) return { kind: "invalid", reason: "beats" };
    notes.push([n.degree, n.beats]);
  }
  const candidate = {
    scale: reply.scale,
    // Clamping the key and speed is harmless; the notes themselves are never changed.
    root: clamp(Math.round(reply.root), 57, 72),
    bpm: clamp(Math.round(reply.bpm), 60, 132),
    notes,
  };
  const tune = Tune.safeParse(candidate);
  if (!tune.success) return { kind: "invalid", reason: "tune limits" };
  const problem = tuneProblem(tune.data);
  if (problem) return { kind: "invalid", reason: problem };
  return { kind: "ok", value: tune.data };
}

/* ---------- Letter ---------- */

const SIGNOFF_OPEN = "<signoff>";
const SIGNOFF_CLOSE = "</signoff>";
const DECLINE = /<\s*decline/i;
/** The prompt's own tags, which a letter must never repeat. */
const ECHO = /<\/?(?:to|from|description|earlier)>/i;
const ECHO_TAGS = ["to", "from", "description", "earlier"].flatMap((t) => [`<${t}>`, `</${t}>`]);
const MARKERS = [SIGNOFF_OPEN, "<decline", ...ECHO_TAGS];

/** Length of the longest suffix of `s` that is a proper prefix of a marker. */
function partialMarkerAt(s: string): number {
  let best = 0;
  for (const marker of MARKERS) {
    for (let n = Math.min(marker.length - 1, s.length); n > best; n--) {
      if (s.endsWith(marker.slice(0, n))) {
        best = n;
        break;
      }
    }
  }
  return best;
}

/**
 * Turns the model's streamed letter into body deltas. The model writes the
 * body, then `<signoff>…</signoff>`, or only `<decline/>`. Deltas leave out
 * leading and trailing whitespace and anything that might be a marker, so
 * they concatenate to exactly the final body.
 *
 * A body longer than the gift's limit (or LETTER_WORD_LIMIT words) is never trimmed (a letter cut short
 * reads worse than a short one): the stream reports `tooLong` as soon as it
 * passes the limit, so the caller can stop the call and ask again. The same
 * goes for a letter that repeats the prompt's tags (`problem`), which are held
 * back so they never reach the screen.
 */
export class LetterStream {
  private raw = "";
  private emitted = 0;
  private start = -1;
  private declinedFlag = false;
  private overLimit = false;
  private echoed = false;

  get declined(): boolean {
    return this.declinedFlag;
  }

  /** The body has passed the letter limit; this answer cannot be used. */
  get tooLong(): boolean {
    return this.overLimit;
  }

  /** Why this answer cannot be used, as soon as that is known; null while it still can. */
  get problem(): "too long" | "repeats the prompt's tags" | null {
    if (this.overLimit) return "too long";
    if (this.echoed) return "repeats the prompt's tags";
    return null;
  }

  /** The text that was sent as deltas so far. */
  get preview(): string {
    return this.start < 0 ? "" : this.raw.slice(this.start, this.emitted);
  }

  /** Adds streamed text; returns the delta to send (possibly empty). */
  push(text: string): string {
    if (this.declinedFlag) return "";
    // Character-level clean-up only, so it is the same whichever way the text was split.
    this.raw += text.replace(/\r/g, "").replace(/\t/g, " ").replace(/[\u0000-\u0008\u000b-\u001f\u007f​⁠﻿]/g, "");
    if (DECLINE.test(this.raw)) {
      this.declinedFlag = true;
      return "";
    }
    if (this.echoed || ECHO.test(this.raw)) {
      this.echoed = true;
      return "";
    }
    if (this.start < 0) {
      const first = this.raw.search(/\S/);
      if (first < 0) return "";
      this.start = first;
    }
    const open = this.raw.indexOf(SIGNOFF_OPEN);
    let end = open >= 0 ? open : this.raw.length - partialMarkerAt(this.raw);
    // Hold back trailing whitespace until more text follows it.
    while (end > this.start && /\s/.test(this.raw[end - 1] as string)) end--;
    if (end - this.start > GIFT_LIMITS.letterBody || countWords(this.raw.slice(this.start, end)) > LETTER_WORD_LIMIT) {
      this.overLimit = true;
      return "";
    }
    if (end <= this.emitted) return "";
    const from = Math.max(this.emitted, this.start);
    const delta = this.raw.slice(from, end);
    this.emitted = end;
    return delta;
  }

  /** The finished letter, or null when it is unusable. */
  finish(fallbackSignoff: string): { body: string; signoff: string } | null {
    if (this.declinedFlag || this.problem) return null;
    const open = this.raw.indexOf(SIGNOFF_OPEN);
    const body = (open >= 0 ? this.raw.slice(0, open) : this.raw).trim();
    if (body.length < 40 || body.length > GIFT_LIMITS.letterBody || countWords(body) > LETTER_WORD_LIMIT) return null;
    if (body.includes("<signoff") || body.includes("</")) return null;
    let signoff = fallbackSignoff;
    if (open >= 0) {
      const after = this.raw.slice(open + SIGNOFF_OPEN.length);
      const close = after.indexOf(SIGNOFF_CLOSE);
      const line = cleanLine((close >= 0 ? after.slice(0, close) : after).split("\n")[0] ?? "");
      if (line && line.length <= GIFT_LIMITS.letterSignoff && !line.includes("<")) signoff = line;
    }
    return { body, signoff };
  }
}
