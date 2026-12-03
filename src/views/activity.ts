/**
 * What has happened to a sent gift, for the sender's page. Built from three
 * sources that overlap: the gift's stored state (from loading it), the
 * room's full event log (sent on every connect and reconnect), and live
 * events. Every redemption, unlock and note appears once however many of
 * those sources report it. No DOM here: runs in tests.
 */
import type { Gift, GiftState } from "../../shared/gift";
import { REACTIONS, type Phase, type Reaction, type RoomEvent } from "../../shared/protocol";

export type Entry =
  | { key: "opened"; kind: "opened" }
  | { key: string; kind: "redeemed"; objectId: string; index: number }
  | { key: string; kind: "unlocked"; objectId: string }
  | { key: string; kind: "note"; text: string };

export interface Activity {
  phase: Phase;
  /** In the order things happened; unique by key. */
  entries: Entry[];
  reactions: Record<Reaction, number>;
}

/** A live event, as the room's handlers deliver them. */
export type LiveEvent =
  | { k: "phase"; phase: Phase }
  | { k: "redeem"; objectId: string; index: number }
  | { k: "unlock"; objectId: string }
  | { k: "react"; kind: Reaction }
  | { k: "note"; text: string };

function noReactions(): Record<Reaction, number> {
  const counts = {} as Record<Reaction, number>;
  for (const kind of REACTIONS) counts[kind] = 0;
  return counts;
}

const OPENED: Entry = { key: "opened", kind: "opened" };

function redeemKey(objectId: string, index: number): string {
  return `redeem:${objectId}:${index}`;
}

function unlockKey(objectId: string): string {
  return `unlock:${objectId}`;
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
  return { phase: "wrapped", entries: withOpened(fromState(state), "wrapped"), reactions: noReactions() };
}

/**
 * The room's full log arrived (first connect or a reconnect). It replaces
 * everything learned from the room so far; the stored state fills in
 * anything the log does not have.
 */
export function applySync(state: GiftState | null, events: readonly RoomEvent[], phase: Phase): Activity {
  const entries: Entry[] = [];
  const reactions = noReactions();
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
        entries.push({ key: `note:${notes++}`, kind: "note", text: event.text });
        break;
      case "react":
        reactions[event.kind] += 1;
        break;
      case "tear":
        break;
    }
  }
  for (const entry of fromState(state)) if (!has(entries, entry.key)) entries.push(entry);
  return { phase, entries: withOpened(entries, opened ? "open" : phase), reactions };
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
      const entry: Entry = { key: `note:${notes}`, kind: "note", text: event.text };
      return { ...activity, entries: withOpened([...activity.entries, entry], activity.phase) };
    }
    case "react":
      return { ...activity, reactions: { ...activity.reactions, [event.kind]: activity.reactions[event.kind] + 1 } };
  }
}

/** Whether the recipient has got into the box. */
export function isOpened(activity: Activity): boolean {
  return activity.phase === "open" || has(activity.entries, OPENED.key);
}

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
  }
}
