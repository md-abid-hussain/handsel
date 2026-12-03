/**
 * What has happened to a sent gift, for the sender's page. Built from three
 * sources that overlap: the gift's stored state (from loading it), the
 * room's full event log (sent on every connect and reconnect), and live
 * events. Every redemption, unlock, note and reaction appears once however
 * many of those sources report it. No DOM here: runs in tests.
 */
import type { Gift, GiftState } from "../../shared/gift";
import type { Phase, Reaction, RoomEvent } from "../../shared/protocol";

export type Entry =
  | { key: "opened"; kind: "opened" }
  | { key: string; kind: "redeemed"; objectId: string; index: number }
  | { key: string; kind: "unlocked"; objectId: string }
  /** `by`: who wrote it (their browser in the room), when known. */
  | { key: string; kind: "note"; text: string; by?: string }
  /**
   * Someone's reaction: one entry per person (per browser in the room), the
   * one they have chosen now. Choosing another moves it to the end, under a
   * new key, as something new that happened.
   */
  | { key: string; kind: "reacted"; reaction: Reaction; by: string };

/** What came back from them: a note or a reaction, each a reply of its own. */
export type Reply = Extract<Entry, { kind: "note" | "reacted" }>;

export interface Activity {
  phase: Phase;
  /** In the order things happened; unique by key. */
  entries: Entry[];
}

/** A live event, as the room's handlers deliver them. */
export type LiveEvent =
  | { k: "phase"; phase: Phase }
  | { k: "redeem"; objectId: string; index: number }
  | { k: "unlock"; objectId: string }
  | { k: "react"; kind: Reaction; by: string }
  | { k: "note"; text: string; by?: string };

const OPENED: Entry = { key: "opened", kind: "opened" };

function redeemKey(objectId: string, index: number): string {
  return `redeem:${objectId}:${index}`;
}

function unlockKey(objectId: string): string {
  return `unlock:${objectId}`;
}

/**
 * Notes are keyed by their place among the notes, the same whether they came
 * in the full log or one at a time, so a key names the same reply on every
 * load of the page.
 */
function noteKey(n: number): string {
  return `note:${n}`;
}

/** A person's reaction, by who and how many times they have changed it. */
function reactKey(by: string, n: number): string {
  return `react:${by}:${n}`;
}

/**
 * A reaction arrives: it becomes that person's one reaction. The same one
 * again changes nothing; a different one replaces theirs and moves to the end.
 */
function withReaction(entries: Entry[], by: string, reaction: Reaction): Entry[] {
  const current = entries.find((e): e is Extract<Entry, { kind: "reacted" }> => e.kind === "reacted" && e.by === by);
  if (current?.reaction === reaction) return entries;
  const n = current ? Number(current.key.slice(current.key.lastIndexOf(":") + 1)) + 1 : 0;
  const rest = current ? entries.filter((e) => e !== current) : entries;
  return [...rest, { key: reactKey(by, n), kind: "reacted", reaction, by }];
}

function has(entries: readonly Entry[], key: string): boolean {
  return entries.some((e) => e.key === key);
}

/** Once anything has come back, the box was clearly opened, whatever the phase says. */
function withOpened(entries: Entry[], phase: Phase): Entry[] {
  if (has(entries, OPENED.key)) return entries;
  if (phase === "open" || entries.length > 0) return [OPENED, ...entries];
  return entries;
}

function fromState(state: GiftState | null): Entry[] {
  if (!state) return [];
  const entries: Entry[] = [];
  for (const [objectId, indexes] of Object.entries(state.redeemed)) {
    for (const index of [...indexes].sort((a, b) => a - b)) {
      entries.push({ key: redeemKey(objectId, index), kind: "redeemed", objectId, index });
    }
  }
  for (const objectId of state.unlocked) entries.push({ key: unlockKey(objectId), kind: "unlocked", objectId });
  return entries;
}

/** Before the room has said anything: what loading the gift told us. */
export function initialActivity(state: GiftState | null): Activity {
  return { phase: "wrapped", entries: withOpened(fromState(state), "wrapped") };
}

/**
 * The room's full log arrived (first connect or a reconnect). It replaces
 * everything learned from the room so far; the stored state fills in
 * anything the log does not have.
 */
export function applySync(state: GiftState | null, events: readonly RoomEvent[], phase: Phase): Activity {
  let entries: Entry[] = [];
  let notes = 0;
  let opened = phase === "open";
  for (const event of events) {
    switch (event.k) {
      case "phase":
        if (event.phase === "open") opened = true;
        break;
      case "redeem": {
        const key = redeemKey(event.objectId, event.index);
        if (!has(entries, key)) entries.push({ key, kind: "redeemed", objectId: event.objectId, index: event.index });
        break;
      }
      case "unlock": {
        const key = unlockKey(event.objectId);
        if (!has(entries, key)) entries.push({ key, kind: "unlocked", objectId: event.objectId });
        break;
      }
      case "note":
        entries.push({ key: noteKey(notes++), kind: "note", text: event.text, by: event.by });
        break;
      case "react":
        entries = withReaction(entries, event.by, event.kind);
        break;
      case "tear":
        break;
    }
  }
  for (const entry of fromState(state)) if (!has(entries, entry.key)) entries.push(entry);
  return { phase, entries: withOpened(entries, opened ? "open" : phase) };
}

/** One live event, on top of what is already known. */
export function applyLive(activity: Activity, event: LiveEvent): Activity {
  switch (event.k) {
    case "phase":
      return { ...activity, phase: event.phase, entries: withOpened(activity.entries, event.phase) };
    case "redeem": {
      const key = redeemKey(event.objectId, event.index);
      if (has(activity.entries, key)) return activity;
      const entry: Entry = { key, kind: "redeemed", objectId: event.objectId, index: event.index };
      return { ...activity, entries: withOpened([...activity.entries, entry], activity.phase) };
    }
    case "unlock": {
      const key = unlockKey(event.objectId);
      if (has(activity.entries, key)) return activity;
      const entry: Entry = { key, kind: "unlocked", objectId: event.objectId };
      return { ...activity, entries: withOpened([...activity.entries, entry], activity.phase) };
    }
    case "note": {
      const notes = activity.entries.filter((e) => e.kind === "note").length;
      const entry: Entry = { key: noteKey(notes), kind: "note", text: event.text, ...(event.by ? { by: event.by } : {}) };
      return { ...activity, entries: withOpened([...activity.entries, entry], activity.phase) };
    }
    case "react": {
      const entries = withReaction(activity.entries, event.by, event.kind);
      return entries === activity.entries ? activity : { ...activity, entries: withOpened(entries, activity.phase) };
    }
  }
}

export function isReply(entry: Entry): entry is Reply {
  return entry.kind === "note" || entry.kind === "reacted";
}

/**
 * One moment of the sender's page playing a reply: a person's notes and
 * their reaction shown together, with one burst, their reaction's, or none
 * when they chose no reaction.
 */
export interface ReplyStep {
  entries: Reply[];
  reaction: Reaction | null;
}

/** Each reply on its own: how live arrivals play. Notes pop nothing; a reaction pops. */
export function stepOf(reply: Reply): ReplyStep {
  return { entries: [reply], reaction: reply.kind === "reacted" ? reply.reaction : null };
}

/**
 * Replies grouped by who sent them, one step per person, in the order of
 * each person's latest reply. Notes of unknown authorship stand alone.
 */
export function replySteps(replies: readonly Reply[]): ReplyStep[] {
  const groups = new Map<string, Reply[]>();
  const order: string[] = [];
  replies.forEach((reply, i) => {
    const who = reply.by ?? `unknown:${i}`;
    const group = groups.get(who);
    if (group) {
      group.push(reply);
      order.splice(order.indexOf(who), 1);
    } else groups.set(who, [reply]);
    order.push(who);
  });
  return order.map((who) => {
    const entries = groups.get(who) ?? [];
    const reacted = entries.find((e) => e.kind === "reacted");
    return { entries, reaction: reacted?.kind === "reacted" ? reacted.reaction : null };
  });
}

/**
 * On opening the page: the replies not yet played here, one step per
 * person, newest `most` people only; the rest are passed over.
 */
export function stepsToPlay(entries: readonly Entry[], seen: ReadonlySet<string>, most: number): { steps: ReplyStep[]; skip: Reply[] } {
  const steps = replySteps(entries.filter(isReply).filter((e) => !seen.has(e.key)));
  const cut = Math.max(0, steps.length - Math.max(0, most));
  return { steps: steps.slice(cut), skip: steps.slice(0, cut).flatMap((step) => step.entries) };
}

/**
 * The replies this browser has not shown yet, oldest first, split into the
 * few most recent to play now and the rest, which are only marked as seen.
 */
export function repliesToPlay(entries: readonly Entry[], seen: ReadonlySet<string>, most: number): { play: Reply[]; skip: Reply[] } {
  const waiting = entries.filter(isReply).filter((e) => !seen.has(e.key));
  const cut = Math.max(0, waiting.length - Math.max(0, most));
  return { play: waiting.slice(cut), skip: waiting.slice(0, cut) };
}

/** Whether the recipient has got into the box. */
export function isOpened(activity: Activity): boolean {
  return activity.phase === "open" || has(activity.entries, OPENED.key);
}

/** A reaction as a line of its own, worded like the other entries. */
export const REACTION_LINE: Record<Reaction, string> = {
  confetti: "Sent you confetti",
  heart: "Sent you love",
  clap: "Sent you a bravo",
  wow: "Sent you a wow",
};

/** The words for one entry, using the gift's own text where there is some. */
export function describeEntry(entry: Entry, gift: Gift | null): { line: string; quote?: string } {
  switch (entry.kind) {
    case "opened":
      return { line: "Opened the box" };
    case "redeemed": {
      const coupons = gift?.objects.find((o) => o.id === entry.objectId);
      const promise = coupons?.type === "coupons" ? coupons.promises[entry.index] : undefined;
      return promise ? { line: "Redeemed a promise", quote: promise } : { line: "Redeemed a promise" };
    }
    case "unlocked": {
      const ticket = gift?.objects.find((o) => o.id === entry.objectId);
      const title = ticket?.type === "ticket" ? ticket.title : "";
      return title ? { line: "Revealed the ticket", quote: title } : { line: "Revealed a ticket" };
    }
    case "note":
      return { line: "Sent you a note", quote: entry.text };
    case "reacted":
      return { line: REACTION_LINE[entry.reaction] };
  }
}
