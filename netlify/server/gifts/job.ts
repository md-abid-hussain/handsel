/**
 * The gift-making job: a visible sequence of steps (wrapping, letter, coupons,
 * tune), each announced as it starts and finishes, streamed to the giver.
 *
 * Each step asks the model, checks the answer, retries once, and otherwise
 * falls back to hand-written templates, so a gift always comes out. Only a
 * description the model declines, or the client leaving, ends a job early.
 */
import {
  Gift,
  GIFT_LIMITS,
  type CouponsObject,
  type GenerateEvent,
  type GenerateRequest,
  type GenerateStep,
  type GiftObject,
  type LetterObject,
  type RerollRequest,
  type Tune,
  type Wrapping,
} from "../../../shared/gift.ts";
import {
  BRIEF_SCHEMA,
  briefPrompt,
  COUPONS_SCHEMA,
  couponsPrompt,
  letterPrompt,
  TUNE_SCHEMA,
  tunePrompt,
  WRAPPING_SCHEMA,
  wrappingPrompt,
  type Brief,
} from "./prompts.ts";
import { callJson, classifyError, errorLabel, STEP_EFFORT, streamText, type ModelClient } from "./model.ts";
import {
  checkBrief,
  checkCoupons,
  checkTune,
  checkWrapping,
  fixSignoff,
  LetterStream,
  readBrief,
  type Checked,
} from "./sanitize.ts";
import { pause, type EventSink } from "./sse.ts";
import {
  chunkText,
  templateCoupons,
  templateLetter,
  templateWrapping,
  type CouponsText,
  type LetterText,
  type WrappingChoice,
} from "./templates.ts";

export interface JobSettings {
  /** null: no model at all for this job (no key, daily cap reached). */
  client: ModelClient | null;
  model: string;
  /** Hard time budget for the whole job; steps after it use templates. */
  budgetMs: number;
  /** Longest a single model call may take. */
  callTimeoutMs: number;
  /** Pause before a template step's result, so the screen behaves as with the model. */
  pauseMs: number;
  /** Pause between template letter pieces. */
  deltaPauseMs: number;
  newObjectId: () => string;
  /** Briefs kept between a gift's first call and its re-rolls. */
  briefs?: BriefCache;
  /** Development only: sees each job's brief (try-generate prints it). */
  onBrief?: (brief: Brief | null) => void;
}

export const DECLINED_MESSAGE = "We can't make a gift from that description, so please describe the person kindly and try again.";

type Outcome<T> = { kind: "ok"; value: T } | { kind: "declined" } | { kind: "fallback" } | { kind: "aborted" };

/** State shared by the steps of one job. */
class Run {
  readonly sink: EventSink;
  readonly signal: AbortSignal;
  readonly budget: AbortSignal;
  readonly settings: JobSettings;
  /** False once the model is known not to work for this request. */
  useModel: boolean;
  usedTemplate = false;

  constructor(settings: JobSettings, sink: EventSink, signal: AbortSignal) {
    this.settings = settings;
    this.sink = sink;
    this.signal = signal;
    this.budget = AbortSignal.timeout(settings.budgetMs);
    this.useModel = settings.client !== null;
  }

  get gone(): boolean {
    return this.signal.aborted || !this.sink.open;
  }

  send(event: GenerateEvent): void {
    this.sink.send(event);
  }

  step(step: GenerateStep, status: "started" | "done"): void {
    this.send({ type: "step", step, status });
  }

  templatePause(): Promise<void> {
    return pause(this.settings.pauseMs, this.signal);
  }

  /**
   * Runs `attempt` against the model up to twice. Declines end the job; any
   * other failure falls back to the template for this step.
   */
  async withModel<T>(label: string, attempt: (client: ModelClient, signal: AbortSignal, n: number) => Promise<Checked<T>>): Promise<Outcome<T>> {
    const client = this.settings.client;
    if (this.gone) return { kind: "aborted" };
    if (!client || !this.useModel) return { kind: "fallback" };
    for (let n = 0; n < 2; n++) {
      if (this.gone) return { kind: "aborted" };
      if (this.budget.aborted) return { kind: "fallback" };
      const signal = AbortSignal.any([this.signal, this.budget, AbortSignal.timeout(this.settings.callTimeoutMs)]);
      try {
        const result = await attempt(client, signal, n);
        if (result.kind === "ok") return result;
        if (result.kind === "declined") return result;
        console.warn(`[gifts] ${label}: unusable answer (${result.reason})`);
      } catch (error) {
        if (this.gone) return { kind: "aborted" };
        if (this.budget.aborted) {
          console.warn(`[gifts] ${label}: time budget used up`);
          return { kind: "fallback" };
        }
        const action = classifyError(error);
        console.warn(`[gifts] ${label}: model call failed (${errorLabel(error)})`);
        if (action === "fatal") {
          this.useModel = false;
          return { kind: "fallback" };
        }
        if (action === "skip") return { kind: "fallback" };
      }
    }
    return { kind: "fallback" };
  }
}

/** Thrown inside a job to end it with `declined`. */
class Declined extends Error {}
/** Thrown inside a job when the client has gone; nothing more is sent. */
class Gone extends Error {}

function settle<T>(outcome: Outcome<T>): Exclude<Outcome<T>, { kind: "declined" } | { kind: "aborted" }> {
  if (outcome.kind === "declined") throw new Declined();
  if (outcome.kind === "aborted") throw new Gone();
  return outcome;
}

/* ---------- Steps ---------- */

/**
 * Briefs kept from each gift's first call, so re-rolling the letter or the
 * coupons does not have to read the description again. In memory only: after
 * a restart, a re-roll asks for the brief once more.
 */
export class BriefCache {
  private readonly entries = new Map<string, Brief>();
  private readonly max: number;

  constructor(max = 500) {
    this.max = max;
  }

  private static key(request: GenerateRequest): string {
    return `${request.to}\n${request.from}\n${request.about.trim()}`;
  }

  get(request: GenerateRequest): Brief | undefined {
    return this.entries.get(BriefCache.key(request));
  }

  set(request: GenerateRequest, brief: Brief): void {
    const key = BriefCache.key(request);
    this.entries.delete(key);
    this.entries.set(key, brief);
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.max) break;
      this.entries.delete(oldest);
    }
  }
}

function keepBrief(run: Run, request: GenerateRequest, brief: Brief | null): Brief | null {
  if (brief) run.settings.briefs?.set(request, brief);
  run.settings.onBrief?.(brief);
  return brief;
}

/** The wrapping, and the brief read in the same call (null when the model was not used). */
async function makeWrapping(
  run: Run,
  request: GenerateRequest,
  current?: WrappingChoice,
): Promise<{ choice: WrappingChoice; brief: Brief | null }> {
  const outcome = settle(
    await run.withModel<{ choice: WrappingChoice; brief: Brief | null }>("wrapping", async (client, signal) => {
      const prompt = wrappingPrompt(request, current);
      const reply = await callJson(client, run.settings.model, prompt, WRAPPING_SCHEMA, signal, STEP_EFFORT.wrapping);
      if (reply.kind === "refused") return { kind: "declined" };
      if (reply.kind === "invalid") return reply;
      const checked = checkWrapping(reply.value);
      if (checked.kind !== "ok") return checked;
      if (current && sameWrapping(checked.value, current)) return { kind: "invalid", reason: "unchanged" };
      return { kind: "ok", value: { choice: checked.value, brief: readBrief(reply.value) } };
    }),
  );
  if (outcome.kind === "ok") return { choice: outcome.value.choice, brief: keepBrief(run, request, outcome.value.brief) };
  run.usedTemplate = true;
  await run.templatePause();
  return { choice: templateWrapping(request, current), brief: keepBrief(run, request, null) };
}

/**
 * The brief for a re-roll: kept from the first call, or read again. Its
 * "suitable" judgement can decline like any step. Without one, the part is
 * written from the description alone.
 */
async function makeBrief(run: Run, request: GenerateRequest): Promise<Brief | null> {
  const kept = run.settings.briefs?.get(request);
  if (kept) return keepBrief(run, request, kept);
  const outcome = settle(
    await run.withModel<Brief>("brief", async (client, signal) => {
      const reply = await callJson(client, run.settings.model, briefPrompt(request), BRIEF_SCHEMA, signal, STEP_EFFORT.brief);
      if (reply.kind === "refused") return { kind: "declined" };
      if (reply.kind === "invalid") return reply;
      return checkBrief(reply.value);
    }),
  );
  return keepBrief(run, request, outcome.kind === "ok" ? outcome.value : null);
}

function sameWrapping(a: WrappingChoice, b: WrappingChoice): boolean {
  return a.paper === b.paper && a.ribbon === b.ribbon && a.melody === b.melody;
}

async function makeLetter(
  run: Run,
  request: GenerateRequest,
  id: string,
  brief: Brief | null,
  previous?: LetterObject,
): Promise<LetterObject> {
  const fallback = templateLetter(request, previous?.body);
  let streamed = false;
  const outcome = settle(
    await run.withModel<LetterText>("letter", async (client, signal, attempt) => {
      // A second try starts the letter over: "started" again tells the screen to clear it.
      if (streamed) run.step("letter", "started");
      streamed = false;
      const letter = new LetterStream();
      // The second try is asked for a shorter letter, in case the first ran long.
      const prompt = letterPrompt(request, { brief, avoid: previous?.body, tight: attempt > 0 });
      const onText = (text: string) => {
        const delta = letter.push(text);
        if (delta && !run.gone) {
          run.send({ type: "letter-delta", text: delta });
          streamed = true;
        }
        // Stop as soon as it declines or turns out unusable (too long, repeats our tags).
        return !letter.declined && !letter.problem && !run.gone;
      };
      const reply = await streamText(client, run.settings.model, prompt, signal, onText, STEP_EFFORT.letter);
      if (reply.kind === "refused" || letter.declined) return { kind: "declined" };
      if (reply.kind === "invalid") return reply;
      if (letter.problem) return { kind: "invalid", reason: `letter ${letter.problem}` };
      const done = letter.finish(fallback.signoff);
      if (!done) return { kind: "invalid", reason: "letter checks" };
      return { kind: "ok", value: { body: done.body, signoff: fixSignoff(done.signoff, request, fallback.signoff) } };
    }),
  );
  if (outcome.kind === "ok") return { type: "letter", id, ...outcome.value };

  run.usedTemplate = true;
  if (streamed) run.step("letter", "started");
  await run.templatePause();
  for (const piece of chunkText(fallback.body)) {
    if (run.gone) throw new Gone();
    run.send({ type: "letter-delta", text: piece });
    await pause(run.settings.deltaPauseMs, run.signal);
  }
  return { type: "letter", id, ...fallback };
}

async function makeCoupons(
  run: Run,
  request: GenerateRequest,
  id: string,
  brief: Brief | null,
  previous?: CouponsObject,
): Promise<CouponsObject> {
  const outcome = settle(
    await run.withModel<CouponsText>("coupons", async (client, signal) => {
      const prompt = couponsPrompt(request, { brief, avoid: previous?.promises });
      const reply = await callJson(client, run.settings.model, prompt, COUPONS_SCHEMA, signal, STEP_EFFORT.coupons);
      if (reply.kind === "refused") return { kind: "declined" };
      if (reply.kind === "invalid") return reply;
      return checkCoupons(reply.value);
    }),
  );
  if (outcome.kind === "ok") return { type: "coupons", id, ...outcome.value };
  run.usedTemplate = true;
  await run.templatePause();
  return { type: "coupons", id, ...templateCoupons(request, previous?.promises) };
}

/** A tune written for the gift, or null to let the ready-made melody play. */
async function makeTune(run: Run, request: GenerateRequest, fresh: boolean): Promise<Tune | null> {
  const outcome = settle(
    await run.withModel<Tune>("tune", async (client, signal) => {
      const reply = await callJson(client, run.settings.model, tunePrompt(request, fresh), TUNE_SCHEMA, signal, STEP_EFFORT.tune);
      if (reply.kind === "refused") return { kind: "declined" };
      if (reply.kind === "invalid") return reply;
      return checkTune(reply.value);
    }),
  );
  if (outcome.kind === "ok") return outcome.value;
  run.usedTemplate = true;
  await run.templatePause();
  return null;
}

/* ---------- Jobs ---------- */

type Body = (run: Run) => Promise<Gift>;

async function runJob(settings: JobSettings, sink: EventSink, signal: AbortSignal, body: Body): Promise<void> {
  const run = new Run(settings, sink, signal);
  try {
    const gift = await body(run);
    const valid = Gift.safeParse(gift);
    if (!valid.success) {
      console.error("[gifts] assembled gift failed validation");
      run.send({ type: "error", code: "unavailable", message: "Something went wrong while making the gift. Please try again." });
      return;
    }
    run.send({ type: "done", gift: valid.data, source: run.usedTemplate ? "template" : "model" });
  } catch (error) {
    if (error instanceof Declined) {
      run.send({ type: "error", code: "declined", message: DECLINED_MESSAGE });
      return;
    }
    if (error instanceof Gone || run.gone) return;
    throw error;
  }
}

/**
 * Makes a whole gift: wrapping, letter, coupons, tune. The tune goes into the
 * wrapping (it plays as the box opens); there is no music box object any more,
 * and photos, voice notes and tickets only ever come from the giver.
 */
export function runGenerate(request: GenerateRequest, settings: JobSettings, sink: EventSink, signal: AbortSignal): Promise<void> {
  return runJob(settings, sink, signal, async (run) => {
    run.step("wrapping", "started");
    // The first call also reads the description into the brief the letter and coupons are written from.
    const first = await makeWrapping(run, request);
    let wrapping: Wrapping = { ...first.choice, tune: null };
    run.send({ type: "wrapping", wrapping });
    run.step("wrapping", "done");

    run.step("letter", "started");
    const letter = await makeLetter(run, request, settings.newObjectId(), first.brief);
    run.send({ type: "object", object: letter });
    run.step("letter", "done");

    run.step("coupons", "started");
    const coupons = await makeCoupons(run, request, settings.newObjectId(), first.brief);
    run.send({ type: "object", object: coupons });
    run.step("coupons", "done");

    run.step("tune", "started");
    wrapping = { ...wrapping, tune: await makeTune(run, request, false) };
    run.send({ type: "wrapping", wrapping });
    run.step("tune", "done");

    return { v: 1, to: request.to, from: request.from, wrapping, objects: [letter, coupons] };
  });
}

/** Whether a re-roll can be done for this gift; a message when it cannot. */
export function rerollProblem(request: RerollRequest): string | null {
  const { gift, target } = request;
  const full = gift.objects.length >= GIFT_LIMITS.objectsMax;
  if (target === "letter" && full && !gift.objects.some((o) => o.type === "letter")) return "no room for a letter";
  if (target === "coupons" && full && !gift.objects.some((o) => o.type === "coupons")) return "no room for coupons";
  return null;
}

function replaceOrAdd(objects: GiftObject[], next: GiftObject): GiftObject[] {
  const at = objects.findIndex((o) => o.type === next.type);
  if (at < 0) return [...objects, next];
  return objects.map((o, i) => (i === at ? next : o));
}

/**
 * Makes one part again; the rest of the gift, every object id, and objects the
 * model never writes (photos, voice notes, tickets, an old music box) stay as
 * they were.
 */
export function runReroll(request: RerollRequest, settings: JobSettings, sink: EventSink, signal: AbortSignal): Promise<void> {
  const { gift, target } = request;
  const names: GenerateRequest = { to: gift.to, from: gift.from, about: request.about };
  const existing = <T extends GiftObject["type"]>(type: T) =>
    gift.objects.find((o): o is Extract<GiftObject, { type: T }> => o.type === type);

  return runJob(settings, sink, signal, async (run) => {
    switch (target) {
      case "wrapping": {
        run.step("wrapping", "started");
        const { paper, ribbon, melody } = gift.wrapping;
        const { choice } = await makeWrapping(run, names, { paper, ribbon, melody });
        // Keeps the tune and the backdrop.
        const wrapping: Wrapping = { ...gift.wrapping, ...choice };
        run.send({ type: "wrapping", wrapping });
        run.step("wrapping", "done");
        return { ...gift, wrapping };
      }
      case "letter": {
        run.step("letter", "started");
        const previous = existing("letter");
        const brief = await makeBrief(run, names);
        const letter = await makeLetter(run, names, previous?.id ?? settings.newObjectId(), brief, previous);
        run.send({ type: "object", object: letter });
        run.step("letter", "done");
        return { ...gift, objects: replaceOrAdd(gift.objects, letter) };
      }
      case "coupons": {
        run.step("coupons", "started");
        const previous = existing("coupons");
        const brief = await makeBrief(run, names);
        const coupons = await makeCoupons(run, names, previous?.id ?? settings.newObjectId(), brief, previous);
        run.send({ type: "object", object: coupons });
        run.step("coupons", "done");
        return { ...gift, objects: replaceOrAdd(gift.objects, coupons) };
      }
      case "tune": {
        run.step("tune", "started");
        const wrapping: Wrapping = { ...gift.wrapping, tune: await makeTune(run, names, true) };
        run.send({ type: "wrapping", wrapping });
        run.step("tune", "done");
        return { ...gift, wrapping };
      }
    }
  });
}

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Random object id matching the gift schema (8 of [a-z0-9]). */
export function newObjectId(): string {
  const limit = 256 - (256 % ID_ALPHABET.length);
  let id = "";
  while (id.length < 8) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b >= limit) continue;
      id += ID_ALPHABET[b % ID_ALPHABET.length];
      if (id.length === 8) break;
    }
  }
  return id;
}
