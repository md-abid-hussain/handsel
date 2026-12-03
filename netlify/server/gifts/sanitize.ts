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

/** A sentence end: Latin-style marks need a space after them; CJK full-width marks do not. */
const SENTENCE_END = /[.!?…۔।]["'”’)]*(?=\s|$)|[。！？]["'”’」』)]*/g;

/**
 * Shortens a letter to `max` characters at the end of a sentence, or returns
 * null if no sentence end keeps at least 60% of the limit.
 */
export function clampSentences(s: string, max: number): string | null {
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  let end = -1;
  for (const m of head.matchAll(SENTENCE_END)) end = m.index + m[0].length;
  if (end < max * 0.6) return null;
  return head.slice(0, end).trim();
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
const MARKERS = [SIGNOFF_OPEN, "<decline"];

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
 * leading and trailing whitespace and anything that might be a marker, and
 * stop at the body limit, so that normally they concatenate to exactly the
 * final body.
 */
export class LetterStream {
  private raw = "";
  private emitted = 0;
  private start = -1;
  private declinedFlag = false;

  get declined(): boolean {
    return this.declinedFlag;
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
    if (this.start < 0) {
      const first = this.raw.search(/\S/);
      if (first < 0) return "";
      this.start = first;
    }
    const open = this.raw.indexOf(SIGNOFF_OPEN);
    let end = open >= 0 ? open : this.raw.length - partialMarkerAt(this.raw);
    // Hold back trailing whitespace until more text follows it.
    while (end > this.start && /\s/.test(this.raw[end - 1] as string)) end--;
    end = Math.min(end, this.start + GIFT_LIMITS.letterBody);
    if (end <= this.emitted) return "";
    const from = Math.max(this.emitted, this.start);
    const delta = this.raw.slice(from, end);
    this.emitted = end;
    return delta;
  }

  /** The finished letter, or null when it is unusable. */
  finish(fallbackSignoff: string): { body: string; signoff: string } | null {
    if (this.declinedFlag) return null;
    const open = this.raw.indexOf(SIGNOFF_OPEN);
    const cleaned = (open >= 0 ? this.raw.slice(0, open) : this.raw).trim();
    if (cleaned.length < 40 || cleaned.includes("<signoff") || cleaned.includes("</")) return null;
    const body = clampSentences(cleaned, GIFT_LIMITS.letterBody);
    if (!body) return null;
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
