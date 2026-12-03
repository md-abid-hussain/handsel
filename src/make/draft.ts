/**
 * The giver's draft: what they typed, the box as it is being made, the box
 * they are editing, and how many fresh versions they have asked for.
 * Everything here is pure so it can be tested without a browser.
 */
import {
  BACKDROP_IDS,
  GENERATE_STEPS,
  GIFT_LIMITS,
  MELODY_IDS,
  PAPER_IDS,
  RIBBON_IDS,
  type BackdropId,
  type GenerateErrorCode,
  type GenerateEvent,
  type GenerateStep,
  type Gift,
  type GiftObject,
  type GiftObjectType,
  type MelodyId,
  type PaperId,
  type RerollTarget,
  type RibbonId,
  type TicketObject,
  type Tune,
  type Wrapping,
} from "../../shared/gift";

export const STAGES = ["describe", "making", "edit", "send"] as const;
export type Stage = (typeof STAGES)[number];

export interface Inputs {
  to: string;
  from: string;
  about: string;
}

export type StepStatus = "waiting" | "started" | "done";

/** `dropped`: the connection ended before the server said it was done. */
export type StreamErrorCode = GenerateErrorCode | "dropped";

export interface StreamError {
  code: StreamErrorCode;
  message: string;
}

/** A box being made from scratch, as the events arrive. */
export interface Build {
  steps: Record<GenerateStep, StepStatus>;
  /** The letter so far, from `letter-delta` events. */
  letter: string;
  wrapping: Wrapping | null;
  /** Finished objects, in the order they arrived. */
  objects: GiftObject[];
  status: "running" | "done" | "error" | "stopped";
  error: StreamError | null;
  source: "model" | "template" | null;
}

/** A fresh version of one part of the box, being made. */
export interface Reroll {
  target: RerollTarget;
  status: "running" | "error";
  /** The new letter so far, when the letter is being written again. */
  letter: string;
  /** Whether this one has been taken off the giver's allowance yet. */
  counted: boolean;
  error: StreamError | null;
}

export interface Removed {
  object: GiftObject;
  index: number;
}

export interface Draft {
  v: 1;
  stage: Stage;
  inputs: Inputs;
  build: Build | null;
  /** The box being edited; set when a build finishes. */
  gift: Gift | null;
  rerollsUsed: number;
  reroll: Reroll | null;
  /** The last thing taken out of the box, so it can be put back. */
  removed: Removed | null;
  /** Set once the box has been saved and has a link. */
  sentId: string | null;
  /**
   * The tune written for this box, kept aside while the giver tries a
   * ready-made melody, so they can go back to it.
   */
  spareTune?: Tune | null;
}

export function emptyDraft(from = ""): Draft {
  return {
    v: 1,
    stage: "describe",
    inputs: { to: "", from, about: "" },
    build: null,
    gift: null,
    rerollsUsed: 0,
    reroll: null,
    removed: null,
    sentId: null,
    spareTune: null,
  };
}

export function emptyBuild(): Build {
  const steps = {} as Record<GenerateStep, StepStatus>;
  for (const step of GENERATE_STEPS) steps[step] = "waiting";
  return { steps, letter: "", wrapping: null, objects: [], status: "running", error: null, source: null };
}

/** Longest text each editable field may hold. */
export const TEXT_LIMITS = {
  letter: { body: GIFT_LIMITS.letterBody, signoff: GIFT_LIMITS.letterSignoff },
  coupons: { title: GIFT_LIMITS.couponsTitle },
  musicbox: { title: GIFT_LIMITS.musicBoxTitle },
  ticket: {
    title: GIFT_LIMITS.ticketTitle,
    detail: GIFT_LIMITS.ticketDetail,
    code: GIFT_LIMITS.ticketCode,
    url: 500,
    when: GIFT_LIMITS.ticketWhen,
  },
  photos: { title: GIFT_LIMITS.mediaTitle },
  voice: { title: GIFT_LIMITS.mediaTitle },
} as const satisfies Record<GiftObjectType, Record<string, number>>;

export type TextField<T extends GiftObjectType> = keyof (typeof TEXT_LIMITS)[T] & string;

const INPUT_LIMITS: Record<keyof Inputs, number> = {
  to: GIFT_LIMITS.name,
  from: GIFT_LIMITS.name,
  about: GIFT_LIMITS.about,
};

/** Which kind of object each re-roll target rewrites, if any. */
const TARGET_OBJECT: Record<RerollTarget, GiftObjectType | null> = {
  letter: "letter",
  coupons: "coupons",
  tune: "musicbox",
  wrapping: null,
};

export type Action =
  | { type: "input"; field: keyof Inputs; value: string }
  | { type: "start-making" }
  | { type: "build-event"; event: GenerateEvent }
  | { type: "build-failed"; error: StreamError }
  | { type: "stop-making" }
  | { type: "go"; stage: Stage }
  | { type: "edit-text"; id: string; field: string; value: string }
  | { type: "edit-promise"; id: string; index: number; value: string }
  | { type: "add-promise"; id: string }
  | { type: "remove-promise"; id: string; index: number }
  | { type: "remove-object"; id: string }
  | { type: "undo-remove" }
  | { type: "dismiss-undo" }
  | { type: "add-ticket"; id: string }
  | { type: "set-paper"; paper: PaperId }
  | { type: "set-ribbon"; ribbon: RibbonId }
  | { type: "set-backdrop"; backdrop: BackdropId }
  /** "written" is the tune written for this box; anything else is a ready-made melody. */
  | { type: "set-melody"; melody: MelodyId | "written" }
  /** Words in the letter to underline by hand, or null for none. */
  | { type: "set-underline"; id: string; phrase: string | null }
  | { type: "start-reroll"; target: RerollTarget }
  | { type: "reroll-event"; event: GenerateEvent }
  | { type: "reroll-failed"; error: StreamError }
  | { type: "stop-reroll" }
  | { type: "dismiss-reroll" }
  | { type: "sent"; id: string }
  | { type: "reset" };

/* ---------- Questions the screens ask ---------- */

export function rerollsLeft(draft: Draft): number {
  return Math.max(0, GIFT_LIMITS.rerolls - draft.rerollsUsed);
}

export function countOfType(objects: readonly GiftObject[], type: GiftObjectType): number {
  return objects.filter((o) => o.type === type).length;
}

export function canAddTicket(gift: Gift | null): boolean {
  if (!gift) return false;
  return countOfType(gift.objects, "ticket") < GIFT_LIMITS.ticketsMax && gift.objects.length < GIFT_LIMITS.objectsMax;
}

export function canReroll(draft: Draft, target: RerollTarget): boolean {
  const gift = draft.gift;
  if (!gift || draft.reroll?.status === "running" || rerollsLeft(draft) === 0) return false;
  if (target === "letter" || target === "coupons") return gift.objects.some((o) => o.type === target);
  return true;
}

/** True while a re-roll is rewriting the part of the box this belongs to. */
export function isBeingRewritten(draft: Draft, part: GiftObjectType | "paper"): boolean {
  const reroll = draft.reroll;
  if (!reroll || reroll.status !== "running") return false;
  if (part === "paper") return reroll.target === "wrapping";
  return TARGET_OBJECT[reroll.target] === part;
}

/* ---------- The reducer ---------- */

export function reducer(state: Draft, action: Action): Draft {
  switch (action.type) {
    case "input": {
      const value = action.value.slice(0, INPUT_LIMITS[action.field]);
      const inputs = { ...state.inputs, [action.field]: value };
      // Names are shared with the box, so the tag always matches.
      let gift = state.gift;
      if (gift && (action.field === "to" || action.field === "from")) gift = { ...gift, [action.field]: value };
      return { ...state, inputs, gift };
    }

    case "start-making":
      return { ...state, stage: "making", build: emptyBuild() };

    case "build-event":
      return applyBuildEvent(state, action.event);

    case "build-failed":
      if (state.build?.status !== "running") return state;
      return { ...state, build: { ...state.build, status: "error", error: action.error } };

    case "stop-making":
      if (state.build?.status !== "running") return state;
      return { ...state, build: { ...state.build, status: "stopped" } };

    case "go":
      return go(state, action.stage);

    case "edit-text":
      return updateObject(state, action.id, (object) => {
        const limits = TEXT_LIMITS[object.type] as Record<string, number>;
        const max = limits[action.field];
        if (max === undefined) return object;
        return { ...object, [action.field]: action.value.slice(0, max) } as GiftObject;
      });

    case "edit-promise":
      return updateObject(state, action.id, (object) => {
        if (object.type !== "coupons" || action.index < 0 || action.index >= object.promises.length) return object;
        const promises = object.promises.slice();
        promises[action.index] = action.value.slice(0, GIFT_LIMITS.promise);
        return { ...object, promises };
      });

    case "add-promise":
      return updateObject(state, action.id, (object) => {
        if (object.type !== "coupons" || object.promises.length >= GIFT_LIMITS.promisesMax) return object;
        return { ...object, promises: [...object.promises, ""] };
      });

    case "remove-promise":
      return updateObject(state, action.id, (object) => {
        if (object.type !== "coupons" || object.promises.length <= GIFT_LIMITS.promisesMin) return object;
        return { ...object, promises: object.promises.filter((_, i) => i !== action.index) };
      });

    case "remove-object": {
      const gift = state.gift;
      if (!gift) return state;
      const index = gift.objects.findIndex((o) => o.id === action.id);
      const object = gift.objects[index];
      if (!object || isBeingRewritten(state, object.type)) return state;
      return {
        ...state,
        gift: { ...gift, objects: gift.objects.filter((o) => o.id !== action.id) },
        removed: { object, index },
      };
    }

    case "undo-remove": {
      const gift = state.gift;
      const removed = state.removed;
      if (!gift || !removed) return state;
      const { object, index } = removed;
      const maxOfType = object.type === "ticket" ? GIFT_LIMITS.ticketsMax : 1;
      const fits =
        gift.objects.length < GIFT_LIMITS.objectsMax &&
        countOfType(gift.objects, object.type) < maxOfType &&
        !gift.objects.some((o) => o.id === object.id);
      if (!fits) return { ...state, removed: null };
      const objects = gift.objects.slice();
      objects.splice(Math.min(index, objects.length), 0, object);
      return { ...state, gift: { ...gift, objects }, removed: null };
    }

    case "dismiss-undo":
      return state.removed ? { ...state, removed: null } : state;

    case "add-ticket": {
      const gift = state.gift;
      if (!gift || !canAddTicket(gift) || !/^[a-z0-9]{4,12}$/.test(action.id)) return state;
      if (gift.objects.some((o) => o.id === action.id)) return state;
      const ticket: TicketObject = { type: "ticket", id: action.id, title: "", detail: "", code: "", url: "", when: "" };
      return { ...state, gift: { ...gift, objects: [...gift.objects, ticket] } };
    }

    case "set-paper": {
      const gift = state.gift;
      if (!gift || !PAPER_IDS.includes(action.paper) || isBeingRewritten(state, "paper")) return state;
      return { ...state, gift: { ...gift, wrapping: { ...gift.wrapping, paper: action.paper } } };
    }

    case "set-ribbon": {
      const gift = state.gift;
      if (!gift || !RIBBON_IDS.includes(action.ribbon) || isBeingRewritten(state, "paper")) return state;
      return { ...state, gift: { ...gift, wrapping: { ...gift.wrapping, ribbon: action.ribbon } } };
    }

    case "set-backdrop": {
      const gift = state.gift;
      if (!gift || !BACKDROP_IDS.includes(action.backdrop)) return state;
      return { ...state, gift: { ...gift, wrapping: { ...gift.wrapping, backdrop: action.backdrop } } };
    }

    case "set-melody": {
      const gift = state.gift;
      if (!gift || (state.reroll?.status === "running" && state.reroll.target === "tune")) return state;
      const { wrapping } = gift;
      if (action.melody === "written") {
        if (wrapping.tune || !state.spareTune) return state;
        return { ...state, gift: { ...gift, wrapping: { ...wrapping, tune: state.spareTune } }, spareTune: null };
      }
      if (!MELODY_IDS.includes(action.melody)) return state;
      if (!wrapping.tune && wrapping.melody === action.melody) return state;
      return {
        ...state,
        gift: { ...gift, wrapping: { ...wrapping, tune: null, melody: action.melody } },
        spareTune: wrapping.tune ?? state.spareTune ?? null,
      };
    }

    case "set-underline":
      return updateObject(state, action.id, (object) => {
        if (object.type !== "letter") return object;
        const phrase = action.phrase?.replace(/\s+/g, " ").trim().slice(0, GIFT_LIMITS.letterUnderline).trim() ?? "";
        if (!phrase) {
          if (object.underline === undefined) return object;
          const { underline: _gone, ...rest } = object;
          return rest;
        }
        return phrase === object.underline ? object : { ...object, underline: phrase };
      });

    case "start-reroll":
      if (!canReroll(state, action.target)) return state;
      return {
        ...state,
        reroll: { target: action.target, status: "running", letter: "", counted: false, error: null },
      };

    case "reroll-event":
      return applyRerollEvent(state, action.event);

    case "reroll-failed":
      if (state.reroll?.status !== "running") return state;
      return { ...state, reroll: { ...state.reroll, status: "error", error: action.error } };

    case "stop-reroll":
    case "dismiss-reroll":
      return state.reroll ? { ...state, reroll: null } : state;

    case "sent":
      return { ...state, sentId: action.id };

    case "reset":
      return emptyDraft(state.inputs.from);
  }
}

function go(state: Draft, stage: Stage): Draft {
  if (stage === state.stage) return state;
  if ((stage === "edit" || stage === "send") && !state.gift) return state;
  if (stage === "making" && !state.build) return state;
  // Leaving while the box is still being made stops it.
  const build = state.build?.status === "running" && stage !== "making" ? { ...state.build, status: "stopped" as const } : state.build;
  return { ...state, stage, build };
}

function updateObject(state: Draft, id: string, change: (object: GiftObject) => GiftObject): Draft {
  const gift = state.gift;
  if (!gift) return state;
  const index = gift.objects.findIndex((o) => o.id === id);
  const object = gift.objects[index];
  if (!object || isBeingRewritten(state, object.type)) return state;
  const next = change(object);
  if (next === object) return state;
  const objects = gift.objects.slice();
  objects[index] = next;
  return { ...state, gift: { ...gift, objects } };
}

function applyBuildEvent(state: Draft, event: GenerateEvent): Draft {
  const build = state.build;
  if (!build || build.status !== "running") return state;
  switch (event.type) {
    case "step":
      return { ...state, build: { ...build, steps: { ...build.steps, [event.step]: event.status } } };
    case "letter-delta":
      return { ...state, build: { ...build, letter: build.letter + event.text } };
    case "wrapping":
      return { ...state, build: { ...build, wrapping: event.wrapping } };
    case "object": {
      const index = build.objects.findIndex((o) => o.id === event.object.id);
      const objects = build.objects.slice();
      if (index === -1) objects.push(event.object);
      else objects[index] = event.object;
      return { ...state, build: { ...build, objects } };
    }
    case "done":
      return {
        ...state,
        build: { ...build, status: "done", source: event.source, wrapping: event.gift.wrapping },
        gift: event.gift,
        inputs: { ...state.inputs, to: event.gift.to, from: event.gift.from },
        rerollsUsed: 0,
        reroll: null,
        removed: null,
        sentId: null,
        spareTune: null,
      };
    case "error":
      return { ...state, build: { ...build, status: "error", error: { code: event.code, message: event.message } } };
  }
}

/** Swaps in an object of a re-roll: same id first, else the one object of that kind. */
function replaceObject(objects: readonly GiftObject[], incoming: GiftObject): GiftObject[] {
  let index = objects.findIndex((o) => o.id === incoming.id);
  if (index === -1 && incoming.type !== "ticket") index = objects.findIndex((o) => o.type === incoming.type);
  if (index === -1) return objects.slice();
  const next = objects.slice();
  next[index] = incoming;
  return next;
}

function applyWrapping(current: Wrapping, incoming: Wrapping, target: RerollTarget): Wrapping {
  if (target === "wrapping") {
    const next = { ...current, paper: incoming.paper, ribbon: incoming.ribbon };
    return incoming.backdrop ? { ...next, backdrop: incoming.backdrop } : next;
  }
  if (target === "tune") return { ...current, tune: incoming.tune, melody: incoming.melody };
  return current;
}

/** Takes just the re-rolled part out of the server's finished gift. */
function applyPart(gift: Gift, from: Gift, target: RerollTarget): Gift {
  let next: Gift = { ...gift, wrapping: applyWrapping(gift.wrapping, from.wrapping, target) };
  const type = TARGET_OBJECT[target];
  const incoming = type ? from.objects.find((o) => o.type === type) : undefined;
  if (incoming) next = { ...next, objects: replaceObject(next.objects, incoming) };
  return next;
}

function countReroll(state: Draft): Pick<Draft, "rerollsUsed"> & { counted: true } {
  const already = state.reroll?.counted ?? false;
  return { rerollsUsed: already ? state.rerollsUsed : state.rerollsUsed + 1, counted: true };
}

function applyRerollEvent(state: Draft, event: GenerateEvent): Draft {
  const reroll = state.reroll;
  const gift = state.gift;
  if (!reroll || reroll.status !== "running" || !gift) return state;
  const target = reroll.target;

  switch (event.type) {
    case "step":
      return state;
    case "letter-delta":
      if (target !== "letter") return state;
      return { ...state, reroll: { ...reroll, letter: reroll.letter + event.text } };
    case "object": {
      if (TARGET_OBJECT[target] !== event.object.type) return state;
      const { rerollsUsed, counted } = countReroll(state);
      return {
        ...state,
        rerollsUsed,
        gift: { ...gift, objects: replaceObject(gift.objects, event.object) },
        reroll: { ...reroll, counted },
      };
    }
    case "wrapping": {
      if (target !== "wrapping" && target !== "tune") return state;
      const { rerollsUsed, counted } = countReroll(state);
      return {
        ...state,
        rerollsUsed,
        gift: { ...gift, wrapping: applyWrapping(gift.wrapping, event.wrapping, target) },
        reroll: { ...reroll, counted },
        // A newly written tune replaces the one that was kept aside.
        spareTune: target === "tune" ? null : (state.spareTune ?? null),
      };
    }
    case "done": {
      const { rerollsUsed } = countReroll(state);
      return {
        ...state,
        rerollsUsed,
        gift: applyPart(gift, event.gift, target),
        reroll: null,
        spareTune: target === "tune" ? null : (state.spareTune ?? null),
      };
    }
    case "error":
      return { ...state, reroll: { ...reroll, status: "error", error: { code: event.code, message: event.message } } };
  }
}

/* ---------- After a reload ---------- */

/**
 * A stream cannot survive a reload, so a draft that was mid-stream comes
 * back as interrupted; screens that need a box fall back when there is none.
 */
export function settleAfterLoad(draft: Draft): Draft {
  let next = draft;
  if (next.build?.status === "running") {
    next = {
      ...next,
      build: { ...next.build, status: "error", error: { code: "dropped", message: "The page was reloaded." } },
    };
  }
  if (next.reroll) next = { ...next, reroll: null };
  if ((next.stage === "edit" || next.stage === "send") && !next.gift) next = { ...next, stage: "describe" };
  if (next.stage === "making" && !next.build) next = { ...next, stage: "describe" };
  return next;
}

/** A short random id for an object the giver adds. */
export function newObjectId(random: () => number = Math.random): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "t";
  for (let i = 0; i < 7; i++) id += alphabet[Math.floor(random() * alphabet.length)] ?? "x";
  return id;
}
