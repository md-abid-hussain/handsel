/**
 * Development only: a pretend server for the make flow, used when the
 * address has `?mock`. It streams a believable box at a human pace, cutting
 * the stream into awkward chunks the way a real network does.
 *
 *   ?mock               a normal box
 *   ?mock=fast          the same, with no waiting
 *   ?mock=template      a box built from ready-made parts
 *   ?mock=error         the server gives up halfway through the letter
 *   ?mock=drop          the connection drops halfway through the letter
 *   ?mock=declined      the description is refused
 *   ?mock=rate_limited  too many boxes are being made
 *   ?mock=savefail      the first save fails
 */
import {
  GIFT_API,
  PAPER_IDS,
  RIBBON_IDS,
  type GenerateEvent,
  type Gift,
  type GiftObject,
  type RerollTarget,
  type Tune,
  type Wrapping,
} from "../../shared/gift";
import { ROOM_ID_ALPHABET } from "../../shared/protocol";
import type { Fetch } from "./api";

interface Beat {
  wait: number;
  event?: GenerateEvent;
  comment?: string;
  /** End the stream here without a done or error. */
  drop?: true;
}

const encoder = new TextEncoder();

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)] as T;
}

function between(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(abortError());
      },
      { once: true },
    );
  });
}

function abortError(): Error {
  return new DOMException("The operation was aborted.", "AbortError");
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Streams the beats as SSE text, split into uneven chunks. */
function sse(beats: Beat[], signal: AbortSignal | undefined, fast: boolean): Response {
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        let pending = "";
        for (const beat of beats) {
          const wait = fast ? 0 : beat.wait;
          if (wait > 0 && pending) {
            await sendInPieces(controller, pending, signal);
            pending = "";
          }
          if (wait > 0) await sleep(wait, signal);
          if (beat.drop) {
            if (pending) await sendInPieces(controller, pending, signal);
            controller.close();
            return;
          }
          if (beat.comment) pending += `: ${beat.comment}\n\n`;
          if (beat.event) pending += `data: ${JSON.stringify(beat.event)}\n\n`;
        }
        if (pending) await sendInPieces(controller, pending, signal);
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function sendInPieces(controller: ReadableStreamDefaultController<Uint8Array>, text: string, signal?: AbortSignal) {
  // Cut at random places, even inside a line, so the parser earns its keep.
  const cuts = Math.random() < 0.5 ? 1 : Math.ceil(between(1, 4));
  let rest = text;
  for (let i = 1; i < cuts && rest.length > 2; i++) {
    const at = Math.floor(between(1, rest.length - 1));
    controller.enqueue(encoder.encode(rest.slice(0, at)));
    rest = rest.slice(at);
    await sleep(between(2, 20), signal);
  }
  controller.enqueue(encoder.encode(rest));
}

/* ---------- What the pretend server writes ---------- */

function letterFor(to: string, from: string, version: number): { body: string; signoff: string } {
  const bodies = [
    `Dear ${to},\n\nI kept a list this year of small things that made me think of you. It got long. The way you hum when you cook, the terrible jokes you save for the worst moments, how you always seem to know when to call.\n\nThis box is a few of those things, handed back. Use the promises whenever you like. I mean every one of them.`,
    `${to},\n\nI tried to write something clever and gave up. The truth is simpler: things are better with you around, and I don't say that nearly enough.\n\nSo here it is, in writing, where you can keep it. Open the promises one at a time, or all at once. Your call.`,
    `Hello ${to},\n\nDo you remember the night the power went out and we played cards by torchlight until two? I think about it more than you'd guess.\n\nHere's to more nights like that, and to you, exactly as you are.`,
  ];
  return { body: bodies[version % bodies.length] ?? "", signoff: `Love, ${from}` };
}

const PROMISE_SETS = [
  { title: "Promises, good any time", promises: ["One slow breakfast, made by me", "An afternoon with our phones away", "The last slice, no questions asked"] },
  { title: "Yours to cash in", promises: ["A long walk, your choice of route", "I'll do the washing up for a week", "One film night, you pick", "A proper catch-up, just us"] },
  { title: "I promise", promises: ["Breakfast in bed, with the good jam", "Two hours of help with anything"] },
];

const TUNES: Tune[] = [
  {
    scale: "pentatonic",
    root: 67,
    bpm: 96,
    notes: [
      [2, 1], [4, 1], [5, 1.5], [4, 0.5], [2, 1], [0, 1], [1, 2], [null, 1],
      [2, 1], [4, 1], [6, 1.5], [5, 0.5], [4, 1], [2, 1], [3, 3],
      [4, 1], [5, 1], [4, 1], [2, 1], [1, 1], [0, 0.5], [1, 0.5], [0, 3],
    ],
  },
  {
    scale: "major",
    root: 65,
    bpm: 108,
    notes: [
      [4, 1], [4, 0.5], [5, 0.5], [7, 1], [6, 1], [4, 2], [2, 1], [3, 1],
      [4, 1.5], [2, 0.5], [0, 2], [null, 1], [7, 1], [9, 1], [8, 1], [7, 1],
      [5, 1], [4, 1], [2, 2], [4, 1], [1, 1], [0, 3],
    ],
  },
];

let rerollCount = 0;

function generateBeats(input: { to?: string; from?: string }, variant: string): Beat[] {
  const to = (input.to ?? "").trim() || "you";
  const from = (input.from ?? "").trim() || "me";

  if (variant === "declined") {
    return [
      { wait: 700, event: { type: "step", step: "wrapping", status: "started" } },
      { wait: 600, event: { type: "error", code: "declined", message: "The description could not be used." } },
    ];
  }

  const wrapping: Wrapping = { paper: pick(PAPER_IDS), ribbon: pick(RIBBON_IDS), melody: "lullaby", tune: null };
  const { body, signoff } = letterFor(to, from, 0);
  // The last few words of the first full sentence, as a phrase the model might pick to underline.
  const sentence = body.split(/[.!?\n]/).find((part) => part.trim().split(" ").length >= 6);
  const underline = sentence?.trim().split(" ").slice(-4).join(" ").slice(0, 48);
  const letter: GiftObject = { type: "letter", id: "letter1", body, signoff, ...(underline ? { underline } : {}) };
  const set = PROMISE_SETS[0]!;
  const coupons: GiftObject = { type: "coupons", id: "coupons1", title: set.title, promises: set.promises };
  const musicbox: GiftObject = { type: "musicbox", id: "musicbox1", title: `${to}'s tune`.slice(0, 40) };
  const tuned: Wrapping = { ...wrapping, tune: TUNES[0] ?? null };
  const gift: Gift = { v: 1, to, from, wrapping: tuned, objects: [letter, coupons, musicbox] };

  const beats: Beat[] = [
    { wait: 250, comment: "ok" },
    { wait: 350, event: { type: "step", step: "wrapping", status: "started" } },
    { wait: 1000, event: { type: "wrapping", wrapping } },
    { wait: 300, event: { type: "step", step: "wrapping", status: "done" } },
    { wait: 250, event: { type: "step", step: "letter", status: "started" } },
    { wait: 900, comment: "keep-alive" },
  ];

  const half = Math.floor(body.length / 2);
  let i = 0;
  while (i < body.length) {
    const size = Math.ceil(between(2, 9));
    beats.push({ wait: Math.random() < 0.2 ? 0 : between(30, 120), event: { type: "letter-delta", text: body.slice(i, i + size) } });
    i += size;
    if (variant === "error" && i >= half) {
      beats.push({ wait: 600, event: { type: "error", code: "unavailable", message: "The writer stopped responding." } });
      return beats;
    }
    if (variant === "drop" && i >= half) {
      beats.push({ wait: 600, drop: true });
      return beats;
    }
  }

  beats.push(
    { wait: 350, event: { type: "object", object: letter } },
    { wait: 120, event: { type: "step", step: "letter", status: "done" } },
    { wait: 250, event: { type: "step", step: "coupons", status: "started" } },
    { wait: 1700, event: { type: "object", object: coupons } },
    { wait: 120, event: { type: "step", step: "coupons", status: "done" } },
    { wait: 250, event: { type: "step", step: "tune", status: "started" } },
    { wait: 1500, event: { type: "wrapping", wrapping: tuned } },
    { wait: 150, event: { type: "object", object: musicbox } },
    { wait: 120, event: { type: "step", step: "tune", status: "done" } },
    { wait: 300, event: { type: "done", gift, source: variant === "template" ? "template" : "model" } },
  );
  return beats;
}

function rerollBeats(gift: Gift, target: RerollTarget): Beat[] {
  rerollCount++;
  const replace = (object: GiftObject): Gift => ({
    ...gift,
    objects: gift.objects.map((o) => (o.type === object.type ? object : o)),
  });

  if (target === "letter") {
    const old = gift.objects.find((o) => o.type === "letter");
    const { body, signoff } = letterFor(gift.to, gift.from, rerollCount);
    const letter: GiftObject = { type: "letter", id: old?.id ?? "letter1", body, signoff: old?.type === "letter" ? old.signoff : signoff };
    const beats: Beat[] = [{ wait: 400, event: { type: "step", step: "letter", status: "started" } }];
    for (let i = 0; i < body.length; ) {
      const size = Math.ceil(between(2, 9));
      beats.push({ wait: between(25, 90), event: { type: "letter-delta", text: body.slice(i, i + size) } });
      i += size;
    }
    beats.push(
      { wait: 300, event: { type: "object", object: letter } },
      { wait: 100, event: { type: "step", step: "letter", status: "done" } },
      { wait: 150, event: { type: "done", gift: replace(letter), source: "model" } },
    );
    return beats;
  }

  if (target === "coupons") {
    const old = gift.objects.find((o) => o.type === "coupons");
    const set = PROMISE_SETS[rerollCount % PROMISE_SETS.length]!;
    const coupons: GiftObject = { type: "coupons", id: old?.id ?? "coupons1", title: set.title, promises: set.promises };
    return [
      { wait: 300, event: { type: "step", step: "coupons", status: "started" } },
      { wait: 1600, event: { type: "object", object: coupons } },
      { wait: 100, event: { type: "step", step: "coupons", status: "done" } },
      { wait: 150, event: { type: "done", gift: replace(coupons), source: "model" } },
    ];
  }

  if (target === "tune") {
    const wrapping: Wrapping = { ...gift.wrapping, tune: TUNES[rerollCount % TUNES.length] ?? null };
    return [
      { wait: 300, event: { type: "step", step: "tune", status: "started" } },
      { wait: 1500, event: { type: "wrapping", wrapping } },
      { wait: 100, event: { type: "step", step: "tune", status: "done" } },
      { wait: 150, event: { type: "done", gift: { ...gift, wrapping }, source: "model" } },
    ];
  }

  const others = PAPER_IDS.filter((p) => p !== gift.wrapping.paper);
  const wrapping: Wrapping = { ...gift.wrapping, paper: pick(others), ribbon: pick(RIBBON_IDS) };
  return [
    { wait: 300, event: { type: "step", step: "wrapping", status: "started" } },
    { wait: 1100, event: { type: "wrapping", wrapping } },
    { wait: 100, event: { type: "step", step: "wrapping", status: "done" } },
    { wait: 150, event: { type: "done", gift: { ...gift, wrapping }, source: "model" } },
  ];
}

function roomId(): string {
  let id = "";
  for (let i = 0; i < 10; i++) id += pick(ROOM_ID_ALPHABET.split(""));
  return id;
}

export function createMockFetch(variant: string): Fetch {
  let saves = 0;
  const fast = variant === "fast";
  return async (url, init) => {
    const signal = init.signal ?? undefined;
    const body = (typeof init.body === "string" ? JSON.parse(init.body) : {}) as Record<string, unknown>;

    if (url === GIFT_API.generate) {
      if (variant === "rate_limited") {
        await sleep(500, signal);
        return json(429, { code: "rate_limited", message: "Too many boxes right now." });
      }
      return sse(generateBeats(body as { to?: string; from?: string }, variant), signal, fast);
    }

    if (url === GIFT_API.reroll) {
      return sse(rerollBeats(body.gift as Gift, body.target as RerollTarget), signal, fast);
    }

    if (url === GIFT_API.gifts) {
      await sleep(fast ? 0 : 1100, signal);
      saves++;
      if (variant === "savefail" && saves === 1) return json(503, { error: "unavailable" });
      return json(200, { id: roomId() });
    }

    return json(404, { error: "not found" });
  };
}
