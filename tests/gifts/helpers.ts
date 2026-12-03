import Anthropic from "@anthropic-ai/sdk";
import { MemoryBlobs } from "../../netlify/server/gifts/blobs.ts";
import { createGiftsApp, type GiftRoomEvent, type GiftsAppDeps } from "../../netlify/server/gifts/index.ts";
import type { ModelCallOptions, ModelClient, ModelStream } from "../../netlify/server/gifts/model.ts";
import type { GenerateEvent, GenerateRequest, Gift } from "../../shared/gift.ts";

export { MemoryBlobs };

export type Step = "brief" | "wrapping" | "letter" | "coupons" | "tune";

/** What the fake model does for one call. */
export type Behavior =
  | { kind: "json"; value: unknown }
  | { kind: "text"; chunks: readonly string[]; delayMs?: number; stopReason?: Anthropic.StopReason }
  | { kind: "refusal" }
  | { kind: "error"; error: Error }
  | { kind: "hang" }
  | { kind: "delay"; ms: number; then: Behavior };

/** What the first call reads from REQUEST's description. */
export const GOOD_BRIEF = {
  language: "English",
  relationship: "",
  tone: "warm and gentle",
  facts: ["grows roses", "hums old film songs"],
};
export const GOOD_BRIEF_REPLY = { ...GOOD_BRIEF, suitable: true };
export const GOOD_WRAPPING = { ...GOOD_BRIEF_REPLY, paper: "stars", ribbon: "navy", melody: "wistful" };

export const GOOD_LETTER_CHUNKS = [
  "Dear Ammi,\n\nYour roses",
  " make the whole street smell like summer, and I love",
  " hearing you hum while you water them.\n\nThank you for every song.",
  "\n<sign",
  "off>With love, Sam</signoff>",
];
export const GOOD_LETTER_BODY =
  "Dear Ammi,\n\nYour roses make the whole street smell like summer, and I love hearing you hum while you water them.\n\nThank you for every song.";

export const GOOD_COUPONS = {
  suitable: true,
  title: "Rose garden promises",
  promises: ["An hour of weeding beside you", "Tea in the garden at sunset", "I'll learn one of your old songs"],
};

export const GOOD_TUNE_NOTES: Array<[number | null, number]> = [
  [0, 1], [1, 1], [2, 1], [0, 1], [2, 1], [3, 1], [4, 2], [null, 1],
  [4, 0.5], [5, 0.5], [4, 1], [3, 1], [2, 1], [1, 1], [0, 3],
];
export const GOOD_TUNE = {
  scale: "major",
  root: 64,
  bpm: 96,
  notes: GOOD_TUNE_NOTES.map(([degree, beats]) => ({ degree, beats })),
};

const DEFAULTS: Record<Step, Behavior> = {
  brief: { kind: "json", value: GOOD_BRIEF_REPLY },
  wrapping: { kind: "json", value: GOOD_WRAPPING },
  letter: { kind: "text", chunks: GOOD_LETTER_CHUNKS },
  coupons: { kind: "json", value: GOOD_COUPONS },
  tune: { kind: "json", value: GOOD_TUNE },
};

function stepOf(params: { messages: Anthropic.MessageParam[] }): Step {
  const first = params.messages[0]?.content;
  const prompt = typeof first === "string" ? first : "";
  const part = /^Part: (.+)$/m.exec(prompt)?.[1];
  if (part === "brief and wrapping") return "wrapping";
  if (part === "brief" || part === "letter" || part === "coupons" || part === "tune") return part;
  throw new Error("fake model: unknown step");
}

export function fakeMessage(text: string, stopReason: Anthropic.StopReason = "end_turn"): Anthropic.Message {
  return {
    id: "msg_fake",
    type: "message",
    role: "assistant",
    model: "fake",
    content: [{ type: "text", text, citations: null }],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  } as unknown as Anthropic.Message;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Anthropic.APIUserAbortError());
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new Anthropic.APIUserAbortError());
      },
      { once: true },
    );
  });
}

function hang(signal?: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal?.aborted) return reject(new Anthropic.APIUserAbortError());
    signal?.addEventListener("abort", () => reject(new Anthropic.APIUserAbortError()), { once: true });
  });
}

export interface Call {
  step: Step;
  params: Anthropic.MessageCreateParamsNonStreaming | Anthropic.MessageStreamParams;
  signal: AbortSignal | undefined;
}

/** Stands in for the Anthropic client; never touches the network. */
export class FakeModel implements ModelClient {
  readonly calls: Call[] = [];
  private readonly queues = new Map<Step, Behavior[]>();

  /** Queues behaviours for the next calls of a step; afterwards the default (valid) answer is used. */
  on(step: Step, ...behaviors: Behavior[]): this {
    this.queues.set(step, [...(this.queues.get(step) ?? []), ...behaviors]);
    return this;
  }

  callsFor(step: Step): Call[] {
    return this.calls.filter((c) => c.step === step);
  }

  private next(step: Step): Behavior {
    return this.queues.get(step)?.shift() ?? DEFAULTS[step];
  }

  messages = {
    create: async (params: Anthropic.MessageCreateParamsNonStreaming, options?: ModelCallOptions): Promise<Anthropic.Message> => {
      const step = stepOf(params);
      this.calls.push({ step, params, signal: options?.signal });
      return this.resolveJson(this.next(step), options?.signal);
    },
    stream: (params: Anthropic.MessageStreamParams, options?: ModelCallOptions): ModelStream => {
      const step = stepOf(params);
      this.calls.push({ step, params, signal: options?.signal });
      return this.makeStream(this.next(step), options?.signal);
    },
  };

  private async resolveJson(behavior: Behavior, signal?: AbortSignal): Promise<Anthropic.Message> {
    switch (behavior.kind) {
      case "json":
        return fakeMessage(JSON.stringify(behavior.value));
      case "text":
        return fakeMessage(behavior.chunks.join(""), behavior.stopReason);
      case "refusal":
        return fakeMessage("", "refusal");
      case "error":
        throw behavior.error;
      case "hang":
        return hang(signal);
      case "delay":
        await sleep(behavior.ms, signal);
        return this.resolveJson(behavior.then, signal);
    }
  }

  /** Like the SDK's MessageStream: iterate for events; `finalMessage()` settles when the stream ends. */
  private makeStream(behavior: Behavior, signal?: AbortSignal): ModelStream {
    let settle!: (message: Anthropic.Message) => void;
    let fail!: (error: unknown) => void;
    const final = new Promise<Anthropic.Message>((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });
    final.catch(() => {});
    async function* run(): AsyncGenerator<Anthropic.MessageStreamEvent> {
      let b = behavior;
      while (b.kind === "delay") {
        await sleep(b.ms, signal);
        b = b.then;
      }
      if (b.kind === "error") throw b.error;
      if (b.kind === "hang") await hang(signal);
      if (b.kind === "refusal") {
        settle(fakeMessage("", "refusal"));
        return;
      }
      const chunks = b.kind === "text" ? b.chunks : [JSON.stringify(b.kind === "json" ? b.value : "")];
      for (const text of chunks) {
        if (signal?.aborted) throw new Anthropic.APIUserAbortError();
        if (b.kind === "text" && b.delayMs) await sleep(b.delayMs, signal);
        yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } as Anthropic.MessageStreamEvent;
      }
      settle(fakeMessage(chunks.join(""), b.kind === "text" ? b.stopReason : "end_turn"));
    }
    async function* events(): AsyncGenerator<Anthropic.MessageStreamEvent> {
      try {
        yield* run();
      } catch (error) {
        fail(error);
        throw error;
      }
    }
    const iterable = events();
    return {
      [Symbol.asyncIterator]: () => iterable,
      finalMessage: () => final,
    };
  }
}

export function apiError(status: number): Error {
  return Anthropic.APIError.generate(status, { type: "error", error: { type: "x", message: "fake" } }, "fake", new Headers());
}

export const REQUEST: GenerateRequest = {
  to: "Ammi",
  from: "Sam",
  about: "her name is Ammi, she grows roses and hums old film songs",
};

export interface SetupOptions extends GiftsAppDeps {
  fake?: FakeModel | null;
  blobs?: MemoryBlobs;
  media?: MemoryBlobs;
}

export function setup(options: SetupOptions = {}) {
  let t = Date.UTC(2026, 11, 3, 12, 0, 0);
  const clock = {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
  const fake = options.fake === undefined ? new FakeModel() : options.fake;
  const blobs = options.blobs ?? new MemoryBlobs();
  const media = options.media ?? new MemoryBlobs();
  const roomEvents: Array<{ roomId: string; event: GiftRoomEvent }> = [];
  let n = 0;
  const app = createGiftsApp({
    client: fake,
    now: clock.now,
    giftBlobs: blobs,
    mediaBlobs: media,
    onRoomEvent: (roomId, event) => {
      roomEvents.push({ roomId, event });
    },
    clientIp: (request) => request.headers.get("x-test-ip") ?? "203.0.113.1",
    pauseMs: 0,
    deltaPauseMs: 0,
    newObjectId: () => `obj${(++n).toString().padStart(2, "0")}`,
    ...options,
  });

  const post = (path: string, body: unknown, init: RequestInit & { ip?: string } = {}) =>
    app.request(path, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      ...init,
      headers: { "content-type": "application/json", ...(init.ip ? { "x-test-ip": init.ip } : {}) },
    });

  /** Uploads raw bytes as a photo or voice note. */
  const upload = (kind: string, bytes: Uint8Array<ArrayBuffer>, init: { ip?: string; headers?: Record<string, string> } = {}) =>
    app.request(`/uploads?kind=${kind}`, {
      method: "POST",
      body: bytes,
      headers: { "content-type": "application/octet-stream", ...(init.ip ? { "x-test-ip": init.ip } : {}), ...init.headers },
    });

  /** Stored JSON for a key, as a plain object. */
  const stored = (key: string, from: MemoryBlobs = blobs): Record<string, unknown> | undefined => {
    const raw = from.entries.get(key)?.json;
    return raw === undefined ? undefined : (JSON.parse(raw) as Record<string, unknown>);
  };

  return { app, fake, blobs, media, clock, post, upload, stored, roomEvents };
}

export interface SseRead {
  events: GenerateEvent[];
  comments: string[];
  raw: string;
}

export function parseSse(raw: string): SseRead {
  const events: GenerateEvent[] = [];
  const comments: string[] = [];
  for (const block of raw.split("\n\n")) {
    if (!block) continue;
    for (const line of block.split("\n")) {
      if (line.startsWith("data: ")) events.push(JSON.parse(line.slice(6)) as GenerateEvent);
      else if (line.startsWith(":")) comments.push(line);
      else throw new Error(`unexpected SSE line: ${line}`);
    }
  }
  return { events, comments, raw };
}

export async function readSse(response: Response): Promise<SseRead> {
  return parseSse(await response.text());
}

/** The concatenated letter deltas after the last `step letter started`. */
export function letterText(events: GenerateEvent[]): string {
  let text = "";
  for (const e of events) {
    if (e.type === "step" && e.step === "letter" && e.status === "started") text = "";
    if (e.type === "letter-delta") text += e.text;
  }
  return text;
}

/** Event types in order, with step names, for ordering checks. */
export function shape(events: GenerateEvent[]): string[] {
  return events
    .filter((e) => e.type !== "letter-delta")
    .map((e) => {
      if (e.type === "step") return `${e.step}:${e.status}`;
      if (e.type === "object") return `object:${e.object.type}`;
      if (e.type === "error") return `error:${e.code}`;
      return e.type;
    });
}

export function doneGift(events: GenerateEvent[]): { gift: Gift; source: "model" | "template" } {
  const done = events.at(-1);
  if (!done || done.type !== "done") throw new Error(`stream did not end with done: ${JSON.stringify(done)}`);
  return { gift: done.gift, source: done.source };
}
