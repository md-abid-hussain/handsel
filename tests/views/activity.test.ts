import { describe, expect, it } from "vitest";
import type { RoomEvent } from "../../shared/protocol";
import {
  applyLive,
  applySync,
  describeEntry,
  initialActivity,
  isOpened,
  type Activity,
  type LiveEvent,
} from "../../src/views/activity";
import { GIFT } from "./fixtures";

const keys = (a: Activity) => a.entries.map((e) => e.key);
const live = (a: Activity, ...events: LiveEvent[]) => events.reduce(applyLive, a);

const LOG: RoomEvent[] = [
  { k: "phase", at: 1, phase: "tearing" },
  { k: "tear", at: 2, s: 0, pts: [0.1, 0.1] },
  { k: "phase", at: 3, phase: "open" },
  { k: "redeem", at: 4, objectId: "coupons1", index: 1 },
  { k: "react", at: 5, by: "p1", kind: "heart" },
  { k: "react", at: 6, by: "p1", kind: "heart" },
  { k: "note", at: 7, by: "p1", text: "Thank you!" },
  { k: "unlock", at: 8, objectId: "ticket1" },
];

describe("sender activity", () => {
  it("starts from the stored state, already counting the box as opened", () => {
    const a = initialActivity({ redeemed: { coupons1: [2, 0] }, unlocked: [] });
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:0", "redeem:coupons1:2"]);
    expect(isOpened(a)).toBe(true);
    expect(initialActivity(null).entries).toEqual([]);
  });

  it("builds everything from the room log, in order", () => {
    const a = applySync(null, LOG, "open");
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:1", "note:0", "unlock:ticket1"]);
    expect(a.reactions).toEqual({ confetti: 0, heart: 2, clap: 0, wow: 0 });
    expect(a.phase).toBe("open");
  });

  it("does not count what both the state and the log report twice", () => {
    const state = { redeemed: { coupons1: [1, 2] }, unlocked: ["ticket1"] };
    const a = applySync(state, LOG, "open");
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:1", "note:0", "unlock:ticket1", "redeem:coupons1:2"]);
  });

  it("ignores live events it already knows, and adds new ones", () => {
    let a = applySync(null, LOG, "open");
    a = live(a, { k: "redeem", objectId: "coupons1", index: 1 }, { k: "unlock", objectId: "ticket1" });
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:1", "note:0", "unlock:ticket1"]);
    a = live(a, { k: "redeem", objectId: "coupons1", index: 0 }, { k: "note", text: "Again" }, { k: "react", kind: "wow" });
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:1", "note:0", "unlock:ticket1", "redeem:coupons1:0", "note:1"]);
    expect(a.reactions.wow).toBe(1);
  });

  it("a reconnect's full log replaces live counts instead of adding to them", () => {
    let a = applySync(null, LOG.slice(0, 5), "open");
    a = live(a, { k: "react", kind: "heart" }, { k: "note", text: "Thank you!" });
    expect(a.reactions.heart).toBe(2);
    const again = applySync(null, LOG, "open");
    expect(again.reactions.heart).toBe(2);
    expect(again.entries.filter((e) => e.kind === "note")).toHaveLength(1);
  });

  it("keeps two notes with the same words as two notes", () => {
    const a = applySync(null, [
      { k: "note", at: 1, by: "p1", text: "Thanks" },
      { k: "note", at: 2, by: "p1", text: "Thanks" },
    ], "open");
    expect(a.entries.filter((e) => e.kind === "note")).toHaveLength(2);
  });

  it("follows the phase, and marks the box opened once", () => {
    let a = applySync(null, [], "wrapped");
    expect(isOpened(a)).toBe(false);
    a = live(a, { k: "phase", phase: "tearing" });
    expect(isOpened(a)).toBe(false);
    a = live(a, { k: "phase", phase: "open" }, { k: "phase", phase: "open" });
    expect(keys(a)).toEqual(["opened"]);
  });

  it("describes entries with the gift's own words", () => {
    const a = applySync(null, LOG, "open");
    expect(a.entries.map((e) => describeEntry(e, GIFT))).toEqual([
      { line: "Opened the box" },
      { line: "Redeemed a promise", quote: "A long walk" },
      { line: "Sent you a note", quote: "Thank you!" },
      { line: "Revealed the ticket", quote: "Two seats at the Tron" },
    ]);
    const unknown = { key: "redeem:gone:9", kind: "redeemed" as const, objectId: "gone", index: 9 };
    expect(describeEntry(unknown, GIFT)).toEqual({ line: "Redeemed a promise" });
  });
});
